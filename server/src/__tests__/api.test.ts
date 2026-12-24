import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { computeHmacHex, getSigningSecret, getWebhookSecret } from '../billing.js';
import { initDatabase } from '../db.js';
import { parseAzureLayoutResult } from '../menuParser.js';

let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  await initDatabase({ inMemory: true });
  app = createApp();
});

describe('MenuBase API end-to-end', () => {
  let tokenA = '';
  let tokenB = '';
  let brandIdA = '';
  let itemIdA = '';

  it('registers two isolated accounts', async () => {
    const resA = await request(app).post('/api/auth/register').send({
      email: 'kitchen-a@example.com',
      password: 'password123',
      ownerName: 'Chef A',
      kitchenName: 'Kitchen A',
      currency: '₹',
    });
    expect(resA.status).toBe(201);
    expect(resA.body.token).toBeTruthy();
    tokenA = resA.body.token;

    const resB = await request(app).post('/api/auth/register').send({
      email: 'kitchen-b@example.com',
      password: 'password123',
      ownerName: 'Chef B',
      kitchenName: 'Kitchen B',
      currency: '$',
    });
    expect(resB.status).toBe(201);
    tokenB = resB.body.token;

    const brandsRes = await request(app)
      .get('/api/brands')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(brandsRes.status).toBe(200);
    expect(brandsRes.body.brands.length).toBe(1);
    brandIdA = brandsRes.body.brands[0].id;
  });

  it('creates menu item under owner account and enforces isolation', async () => {
    const createRes = await request(app)
      .post('/api/menu-items')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        brandId: brandIdA,
        name: 'Smoked Dal Makhani Bowl',
        description: 'Slow-cooked black lentils over cumin rice.',
        price: 299,
        category: 'Bowls',
        image: '🍛',
        inStock: true,
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.item.name).toBe('Smoked Dal Makhani Bowl');
    expect(createRes.body.item.platforms.swiggy.status).toBe('synced');
    itemIdA = createRes.body.item.id;

    // Account B must not see Account A's menu items
    const listB = await request(app)
      .get('/api/menu-items')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(listB.status).toBe(200);
    expect(listB.body.items.length).toBe(0);

    // Account B cannot delete Account A's item
    const delB = await request(app)
      .delete(`/api/menu-items/${itemIdA}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(delB.status).toBe(404);
  });

  it('toggles 86 stock status and writes audit logs', async () => {
    const toggleRes = await request(app)
      .patch(`/api/menu-items/${itemIdA}/stock`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ inStock: false });

    expect(toggleRes.status).toBe(200);
    expect(toggleRes.body.item.inStock).toBe(false);

    const logsRes = await request(app)
      .get('/api/sync/logs')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(logsRes.status).toBe(200);
    expect(logsRes.body.logs.some((l: { triggerSource: string }) => l.triggerSource === 'stock_toggle')).toBe(true);
  });

  it('simulates inbound failure webhook and recovers via platform retry', async () => {
    const whRes = await request(app)
      .post('/api/sync/webhooks/simulate')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ platform: 'zomato', outcome: 'failed', brandId: brandIdA });
    expect(whRes.status).toBe(200);

    const summaryBefore = await request(app)
      .get(`/api/sync/summary?brandId=${brandIdA}`)
      .set('Authorization', `Bearer ${tokenA}`);
    const zomatoBefore = summaryBefore.body.platforms.find((p: { platform: string }) => p.platform === 'zomato');
    expect(zomatoBefore.failed).toBe(1);

    const retryRes = await request(app)
      .post('/api/sync/retry')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ platform: 'zomato', brandId: brandIdA });
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.retriedCount).toBe(1);

    const zomatoAfter = retryRes.body.summary.find((p: { platform: string }) => p.platform === 'zomato');
    expect(zomatoAfter.failed).toBe(0);
    expect(zomatoAfter.synced).toBe(1);
  });

  it('exports and imports CSV menus and enhances descriptions', async () => {
    const enhanceRes = await request(app)
      .post('/api/menu-items/enhance-description')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Masala Fries', category: 'Sides', tone: 'crisp' });
    expect(enhanceRes.status).toBe(200);
    expect(enhanceRes.body.simulated).toBe(true);
    expect(enhanceRes.body.suggestion.length).toBeGreaterThan(20);

    const csvRes = await request(app)
      .get(`/api/menu-items/export-csv?brandId=${brandIdA}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('Smoked Dal Makhani Bowl');

    const importRes = await request(app)
      .post('/api/menu-items/import-csv')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        brandId: brandIdA,
        items: [
          { name: 'Mint Cooler', description: 'Chilled lime & mint', price: 120, category: 'Drinks', image: '🥤', inStock: true },
        ],
      });
    expect(importRes.status).toBe(201);
    expect(importRes.body.importedCount).toBe(1);
  });

  it('prevents plan tier self-upgrade via PATCH /api/auth/me', async () => {
    const patchRes = await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ planTier: 'growth', kitchenName: 'Kitchen A Updated' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.user.kitchenName).toBe('Kitchen A Updated');
    expect(patchRes.body.user.planTier).toBe('starter');
  });

  it('handles Razorpay checkout, HMAC signature verification, cancel/resume, and webhooks', async () => {
    // 1. Check initial test-mode billing status
    const statusRes = await request(app)
      .get('/api/billing/status')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.mode).toBe('test');
    expect(statusRes.body.subscription.planTier).toBe('starter');

    // 2. Create annual Growth checkout session (server-derived ₹23,988 / 2398800 paise)
    const checkoutRes = await request(app)
      .post('/api/billing/checkout')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ planTier: 'growth', billingCycle: 'annual' });
    expect(checkoutRes.status).toBe(201);
    expect(checkoutRes.body.amountPaise).toBe(2398800);
    expect(checkoutRes.body.orderId).toBeTruthy();

    const { paymentRecordId, orderId } = checkoutRes.body;

    // 3. Account B cannot verify Account A's payment
    const crossVerify = await request(app)
      .post('/api/billing/verify')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        paymentRecordId,
        razorpayPaymentId: 'pay_cross_1',
        razorpayOrderId: orderId,
        razorpaySignature: 'bad_sig',
      });
    expect(crossVerify.status).toBe(404);

    // 4. Invalid signature is rejected
    const badSigRes = await request(app)
      .post('/api/billing/verify')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        paymentRecordId,
        razorpayPaymentId: 'pay_bad_1',
        razorpayOrderId: orderId,
        razorpaySignature: '0000000000000000',
      });
    expect(badSigRes.status).toBe(400);

    // 5. Valid HMAC signature activates Growth plan
    const paymentId = 'pay_valid_123';
    const validSig = computeHmacHex(`${orderId}|${paymentId}`, getSigningSecret());
    const verifyRes = await request(app)
      .post('/api/billing/verify')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        paymentRecordId,
        razorpayPaymentId: paymentId,
        razorpayOrderId: orderId,
        razorpaySignature: validSig,
        method: 'upi',
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.verified).toBe(true);
    expect(verifyRes.body.user.planTier).toBe('growth');
    expect(verifyRes.body.subscription.billingCycle).toBe('annual');

    // 6. Cancel at period end and resume
    const cancelRes = await request(app)
      .post('/api/billing/cancel')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ immediate: false });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.subscription.cancelAtPeriodEnd).toBe(true);

    const resumeRes = await request(app)
      .post('/api/billing/resume')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(resumeRes.status).toBe(200);
    expect(resumeRes.body.subscription.cancelAtPeriodEnd).toBe(false);

    // 7. Signed webhook rejects invalid sig and deduplicates valid event_id
    const checkout2 = await request(app)
      .post('/api/billing/checkout')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ planTier: 'growth', billingCycle: 'monthly' });
    expect(checkout2.status).toBe(201);
    expect(checkout2.body.amountPaise).toBe(249900);

    const webhookBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_wh_999',
            order_id: checkout2.body.orderId,
            amount: 249900,
            currency: 'INR',
            method: 'card',
          },
        },
      },
    });

    const badWh = await request(app)
      .post('/api/billing/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', 'invalid_signature')
      .send(webhookBody);
    expect(badWh.status).toBe(400);

    const whSig = computeHmacHex(webhookBody, getWebhookSecret());
    const goodWh = await request(app)
      .post('/api/billing/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', whSig)
      .set('X-Razorpay-Event-Id', 'evt_test_dup_1')
      .send(webhookBody);
    expect(goodWh.status).toBe(200);
    expect(goodWh.body.handled).toBe(true);
    expect(goodWh.body.duplicate).toBe(false);

    const dupWh = await request(app)
      .post('/api/billing/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', whSig)
      .set('X-Razorpay-Event-Id', 'evt_test_dup_1')
      .send(webhookBody);
    expect(dupWh.status).toBe(200);
    expect(dupWh.body.duplicate).toBe(true);

    // Account B is now active on Growth via verified webhook
    const meB = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(meB.body.user.planTier).toBe('growth');

    // 8. Enterprise inquiry persists
    const entRes = await request(app)
      .post('/api/billing/enterprise-inquiry')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ contactEmail: 'ops@kitchen-a.example', brandsCount: 15, message: 'Multi-city rollout' });
    expect(entRes.status).toBe(201);
    expect(entRes.body.inquiry.status).toBe('received');
  });

  it('analyzes menu cards, cleans fields, validates errors, and rejects spoofed PDFs', async () => {
    // 1. Check Document Intelligence status contract
    const statusRes = await request(app)
      .get('/api/menu-import/status')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.modelId).toBe('prebuilt-layout');
    expect(statusRes.body.apiVersion).toBe('2024-11-30');

    // 2. Reject HTML error page disguised as .pdf (magic-byte preflight check)
    const spoofedRes = await request(app)
      .post('/api/menu-import/analyze')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', Buffer.from('<!doctype html><html><body>404</body></html>'), {
        filename: 'fake-menu.pdf',
        contentType: 'application/pdf',
      });
    expect(spoofedRes.status).toBe(400);
    expect(spoofedRes.body.preflight.detectedFormat).toBe('html');

    // 3. Reject empty file
    const emptyRes = await request(app)
      .post('/api/menu-import/analyze')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', Buffer.alloc(0), {
        filename: 'empty.pdf',
        contentType: 'application/pdf',
      });
    expect(emptyRes.status).toBe(400);

    // 4. Parse valid raw menu text and validate missing item name & invalid prices
    const rawRes = await request(app)
      .post('/api/menu-import/analyze')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        rawText: [
          'STARTERS',
          'Paneer Tikka (V) ........ ₹289',
          'Chicken 65 (NV) ......... TBD',
          '₹199',
          'MAINS',
          '[Out of Stock] Tofu Curry (Vegan) ... ₹319',
          'Badam Shake (V) ......... -120',
        ].join('\n'),
      });
    expect(rawRes.status).toBe(200);
    expect(rawRes.body.model_id).toBe('prebuilt-layout');
    expect(rawRes.body.api_version).toBe('2024-11-30');
    expect(rawRes.body.summary.valid_count).toBe(2);
    expect(rawRes.body.summary.invalid_count).toBe(3);

    expect(rawRes.body.sync_payload).toEqual([
      {
        item_name: 'Paneer Tikka',
        price: 289,
        category: 'Starters',
        dietary_tag: 'veg',
        stock_status: 'in_stock',
      },
      {
        item_name: 'Tofu Curry',
        price: 319,
        category: 'Mains',
        dietary_tag: 'vegan',
        stock_status: 'out_of_stock',
      },
    ]);

    // 5. Commit validated items into owner brand
    const commitRes = await request(app)
      .post('/api/menu-import/commit')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ brandId: brandIdA, items: rawRes.body.sync_payload });
    expect(commitRes.status).toBe(201);
    expect(commitRes.body.importedCount).toBe(2);

    // 6. Multipart valid PDF upload hits local_fallback cleanly when Azure endpoint is unset
    const pdfRes = await request(app)
      .post('/api/menu-import/analyze')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', Buffer.from('%PDF-1.4\n%sample'), {
        filename: 'printed-menu.pdf',
        contentType: 'application/pdf',
      });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.body.mode).toBe('local_fallback');
    expect(pdfRes.body.preflight.detectedFormat).toBe('pdf');
    expect(pdfRes.body.summary.total_extracted).toBeGreaterThan(0);

    // 7. Azure prebuilt-layout table output parses into structured JSON
    const tableResult = parseAzureLayoutResult({
      tables: [
        {
          rowCount: 3,
          columnCount: 5,
          cells: [
            { rowIndex: 0, columnIndex: 0, content: 'Item Name' },
            { rowIndex: 0, columnIndex: 1, content: 'Price' },
            { rowIndex: 0, columnIndex: 2, content: 'Category' },
            { rowIndex: 0, columnIndex: 3, content: 'Diet' },
            { rowIndex: 0, columnIndex: 4, content: 'Status' },
            { rowIndex: 1, columnIndex: 0, content: 'Masala Dosa' },
            { rowIndex: 1, columnIndex: 1, content: '₹180' },
            { rowIndex: 1, columnIndex: 2, content: 'Mains' },
            { rowIndex: 1, columnIndex: 3, content: 'Veg' },
            { rowIndex: 1, columnIndex: 4, content: 'In Stock' },
            { rowIndex: 2, columnIndex: 0, content: '' },
            { rowIndex: 2, columnIndex: 1, content: '₹99' },
            { rowIndex: 2, columnIndex: 2, content: 'Sides' },
            { rowIndex: 2, columnIndex: 3, content: 'Vegan' },
            { rowIndex: 2, columnIndex: 4, content: '86' },
          ],
        },
      ],
    });
    expect(tableResult.summary.valid_count).toBe(1);
    expect(tableResult.summary.invalid_count).toBe(1);
    expect(tableResult.valid_items[0]).toMatchObject({
      item_name: 'Masala Dosa',
      price: 180,
      category: 'Mains',
      dietary_tag: 'veg',
      stock_status: 'in_stock',
    });
  });

  it('enforces plan quotas, persists channel prices & modifiers, auto-restores scheduled 86, and handles multi-language enhancer', async () => {
    // 1. Starter account C starts with 1 default brand — creating a 2nd must be blocked (403)
    const regC = await request(app).post('/api/auth/register').send({
      email: 'quota-c@example.com',
      password: 'password123',
      ownerName: 'Chef C',
      kitchenName: 'Starter Kitchen C',
      currency: '₹',
    });
    expect(regC.status).toBe(201);
    const tokenC = regC.body.token;

    const brandFail = await request(app)
      .post('/api/brands')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({ name: 'Second Brand C', cuisine: 'Pizza' });
    expect(brandFail.status).toBe(403);
    expect(brandFail.body.code).toBe('PLAN_LIMIT_REACHED');

    // 2. Account A (upgraded to Growth earlier) can add a 2nd brand!
    const brandOk = await request(app)
      .post('/api/brands')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Growth Second Brand', cuisine: 'Burgers' });
    expect(brandOk.status).toBe(201);

    // 3. Create item with channel price overrides and modifiers
    const itemRes = await request(app)
      .post('/api/menu-items')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({
        name: 'Truffle Smash',
        description: 'Double smash patty',
        price: 299,
        category: 'Burgers',
        image: '🍔',
        inStock: true,
        channelPrices: { swiggy: 349, zomato: 359 },
        modifiers: [
          { name: 'Extra cheese', priceDelta: 40 },
          { name: 'Gluten-free bun', priceDelta: 60 },
        ],
      });
    expect(itemRes.status).toBe(201);
    expect(itemRes.body.item.channelPrices).toEqual({ swiggy: 349, zomato: 359 });
    expect(itemRes.body.item.modifiers).toHaveLength(2);

    // 4. Mark 86 with a past restockAt timer -> GET /api/menu-items auto-restores it
    const pastIso = new Date(Date.now() - 5000).toISOString();
    const pauseRes = await request(app)
      .patch(`/api/menu-items/${itemRes.body.item.id}/stock`)
      .set('Authorization', `Bearer ${tokenC}`)
      .send({ inStock: false, restockAt: pastIso });
    expect(pauseRes.status).toBe(200);
    expect(pauseRes.body.item.inStock).toBe(false);

    const listRes = await request(app)
      .get('/api/menu-items')
      .set('Authorization', `Bearer ${tokenC}`);
    expect(listRes.status).toBe(200);
    const restored = listRes.body.items.find((i: { id: string }) => i.id === itemRes.body.item.id);
    expect(restored.inStock).toBe(true);
    expect(restored.restockAt).toBeNull();

    // 5. Enhance description accepts targetLanguage (falls back cleanly without Azure Translator key)
    const enhRes = await request(app)
      .post('/api/menu-items/enhance-description')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({ name: 'Truffle Smash', category: 'Burgers', tone: 'crisp', targetLanguage: 'hi' });
    expect(enhRes.status).toBe(200);
    expect(enhRes.body.targetLanguage).toBe('hi');
    expect(enhRes.body.provider).toBe('local');
    expect(enhRes.body.suggestion.length).toBeGreaterThan(10);
  });

  it('sets security headers, supports bulk actions, and exports owner-scoped JSON backup', async () => {
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.headers['x-content-type-options']).toBe('nosniff');

    const listA = await request(app)
      .get('/api/menu-items')
      .set('Authorization', `Bearer ${tokenA}`);
    const ids = listA.body.items.slice(0, 2).map((i: { id: string }) => i.id);
    expect(ids.length).toBeGreaterThan(0);

    const bulkRes = await request(app)
      .post('/api/menu-items/bulk')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ ids, action: 'price_adjust', percent: 10 });
    expect(bulkRes.status).toBe(200);
    expect(bulkRes.body.updatedCount).toBe(ids.length);

    const backupRes = await request(app)
      .get('/api/auth/backup')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(backupRes.status).toBe(200);
    expect(backupRes.body.user.email).toBe('kitchen-a@example.com');
    expect(backupRes.body.user.password_hash).toBeUndefined();
    expect(Array.isArray(backupRes.body.brands)).toBe(true);
    expect(Array.isArray(backupRes.body.menuItems)).toBe(true);
  });

  it('enforces logout revocation, CSV formula neutralization, cross-user brandId 404, and webhook amount check', async () => {
    // 1. Cross-user brandId on /api/sync/summary returns 404
    const crossSync = await request(app)
      .get(`/api/sync/summary?brandId=${brandIdA}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(crossSync.status).toBe(404);

    // 2. CSV export neutralizes leading formula characters
    await request(app)
      .post('/api/menu-items')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        brandId: brandIdA,
        name: '=CMD|\'/C calc\'!A0',
        description: '+SUM(1,2)',
        price: 100,
        category: 'Sides',
        image: '🍟',
        inStock: true,
      });
    const csvRes = await request(app)
      .get(`/api/menu-items/export-csv?brandId=${brandIdA}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain("'=CMD|'/C calc'!A0");
    expect(csvRes.text).toContain("'+SUM(1,2)");

    // 3. Login returns unified error message on unknown email
    const badLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'wrongpassword' });
    expect(badLogin.status).toBe(401);
    expect(badLogin.body.error).toBe('Invalid email or password.');

    // 4. Register rejects weak 6-char password
    const weakReg = await request(app)
      .post('/api/auth/register')
      .send({ email: 'weak@example.com', password: '123456' });
    expect(weakReg.status).toBe(400);

    // 5. Logout revokes JWT server-side via token_version
    const regTmp = await request(app)
      .post('/api/auth/register')
      .send({ email: 'revoke@example.com', password: 'strongpassword123' });
    expect(regTmp.status).toBe(201);
    const tmpToken = regTmp.body.token;
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${tmpToken}`);
    expect(logoutRes.status).toBe(200);
    const afterLogout = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${tmpToken}`);
    expect(afterLogout.status).toBe(401);

    // 6. Webhook rejects mismatched amount
    const chk = await request(app)
      .post('/api/billing/checkout')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ planTier: 'growth', billingCycle: 'monthly' });
    const badAmountBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_underpaid',
            order_id: chk.body.orderId,
            amount: 100, // underpaid vs 249900
            currency: 'INR',
          },
        },
      },
    });
    const whSig = computeHmacHex(badAmountBody, getWebhookSecret());
    const badAmountRes = await request(app)
      .post('/api/billing/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', whSig)
      .set('X-Razorpay-Event-Id', 'evt_underpaid_1')
      .send(badAmountBody);
    expect(badAmountRes.status).toBe(200);
    expect(badAmountRes.body.action).toBe('amount_currency_mismatch');
    expect(badAmountRes.body.handled).toBe(false);
  });

  it('supports public QR menu, GST invoice PDF, password reset, team RBAC, dayparting, and dish photo upload', async () => {
    // 1. Public QR menu returns brand + items with zero private email/billing leaks
    const brandsA = await request(app)
      .get('/api/brands')
      .set('Authorization', `Bearer ${tokenA}`);
    const slugA = brandsA.body.brands[0].slug;
    expect(slugA).toBeTruthy();

    const publicRes = await request(app).get(`/api/public/menus/${slugA}`);
    expect(publicRes.status).toBe(200);
    expect(publicRes.body.brand.slug).toBe(slugA);
    expect(publicRes.body.brand.email).toBeUndefined();
    expect(Array.isArray(publicRes.body.items)).toBe(true);

    // 2. GST Invoice PDF returns valid %PDF-1.4 binary
    const billingA = await request(app)
      .get('/api/billing/status')
      .set('Authorization', `Bearer ${tokenA}`);
    const paymentId = billingA.body.payments[0].id;
    const pdfRes = await request(app)
      .get(`/api/billing/invoices/${paymentId}/pdf`)
      .set('Authorization', `Bearer ${tokenA}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.subarray(0, 8).toString('ascii')).toBe('%PDF-1.4');

    // 3. Team RBAC invite & remove
    const inviteRes = await request(app)
      .post('/api/team')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ email: 'line-chef@example.com', displayName: 'Line Chef', role: 'staff' });
    expect(inviteRes.status).toBe(201);
    const delTeam = await request(app)
      .delete(`/api/team/${inviteRes.body.member.id}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(delTeam.status).toBe(200);

    // 4. Dayparting schedule saves and annotates public menu
    const schedRes = await request(app)
      .put('/api/schedules')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ category: 'Sides', startTime: '00:00', endTime: '23:59', enabled: true });
    expect(schedRes.status).toBe(200);
    expect(schedRes.body.schedules.some((s: { category: string }) => s.category === 'Sides')).toBe(true);

    // 5. Dish photo upload validates magic bytes (rejects fake PNG, accepts real PNG header)
    const fakePhoto = await request(app)
      .post(`/api/menu-items/${itemIdA}/photo`)
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('photo', Buffer.from('not-an-image'), { filename: 'fake.png', contentType: 'image/png' });
    expect(fakePhoto.status).toBe(400);

    const tinyPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    const realPhoto = await request(app)
      .post(`/api/menu-items/${itemIdA}/photo`)
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('photo', tinyPng, { filename: 'dish.png', contentType: 'image/png' });
    expect(realPhoto.status).toBe(200);
    expect(realPhoto.body.imageUrl).toMatch(/^\/uploads\/[a-f0-9-]+\.png$/);

    // 6. Password reset flow revokes old JWT and allows login with new password
    const resetUser = await request(app)
      .post('/api/auth/register')
      .send({ email: 'resetme@example.com', password: 'oldpassword123' });
    expect(resetUser.status).toBe(201);
    const oldToken = resetUser.body.token;

    const forgotRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'resetme@example.com' });
    expect(forgotRes.status).toBe(200);
    expect(forgotRes.body.devResetToken).toBeTruthy();

    const doReset = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: forgotRes.body.devResetToken, password: 'newpassword456' });
    expect(doReset.status).toBe(200);

    const oldSessionCheck = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${oldToken}`);
    expect(oldSessionCheck.status).toBe(401);

    const newLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'resetme@example.com', password: 'newpassword456' });
    expect(newLogin.status).toBe(200);
  });
});
