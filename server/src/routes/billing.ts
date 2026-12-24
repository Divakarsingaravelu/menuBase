import crypto from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { getUserById, requireAuth, type AuthedRequest } from '../auth.js';
import {
  activateSubscriptionFromPayment,
  computeHmacHex,
  ensureUserSubscription,
  generateInvoiceNumber,
  getBillingMode,
  getPlanAmountPaise,
  getSigningSecret,
  getWebhookSecret,
  listUserPayments,
  markPaymentFailed,
  PLAN_CATALOG,
  processRazorpayWebhookEvent,
  razorpayApiRequest,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
  type BillingCycle,
} from '../billing.js';
import { execute, queryAll, queryOne } from '../db.js';
import { env } from '../env.js';
import { buildInvoicePdfBuffer } from '../invoicePdf.js';

const router = Router();

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

interface PaymentRecordRow {
  id: string;
  user_id: string;
  subscription_id: string | null;
  provider: 'razorpay' | 'test';
  plan_tier: 'starter' | 'growth' | 'enterprise';
  billing_cycle: 'monthly' | 'annual';
  amount_paise: number;
  currency: string;
  status: 'created' | 'paid' | 'failed' | 'refunded';
  razorpay_order_id: string | null;
  razorpay_subscription_id: string | null;
  razorpay_payment_id: string | null;
  razorpay_signature: string | null;
  method: string | null;
  invoice_number: string | null;
  failure_reason: string | null;
  created_at: string;
  updated_at: string;
}

// Public webhook endpoint authenticated strictly by Razorpay HMAC-SHA256 signature.
router.post('/webhook', (req: RawBodyRequest, res) => {
  const signature = req.headers['x-razorpay-signature'];
  if (typeof signature !== 'string' || !signature.trim()) {
    res.status(400).json({ error: 'Missing X-Razorpay-Signature header.' });
    return;
  }

  const secret = getWebhookSecret();
  if (!secret) {
    res.status(500).json({ error: 'Webhook secret is not configured on the server.' });
    return;
  }

  const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');
  if (!verifyRazorpayWebhookSignature(rawBody, signature.trim(), secret)) {
    res.status(400).json({ error: 'Invalid webhook signature.' });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const eventType = typeof body.event === 'string' ? body.event : '';
  if (!eventType) {
    res.status(400).json({ error: 'Missing webhook event type.' });
    return;
  }

  const headerEventId = req.headers['x-razorpay-event-id'];
  const eventId =
    typeof headerEventId === 'string' && headerEventId.trim()
      ? headerEventId.trim()
      : computeHmacHex(rawBody, secret).slice(0, 32);

  const result = processRazorpayWebhookEvent({
    eventId,
    eventType,
    payload: body,
    signatureValid: true,
    provider: getBillingMode(),
  });

  res.status(200).json({ ok: true, ...result });
});

// All remaining billing endpoints require user authentication.
router.use(requireAuth);

router.get('/invoices/:paymentId/pdf', (req: AuthedRequest, res) => {
  const payment = queryOne<PaymentRecordRow>(
    `SELECT * FROM payment_records WHERE id = ? AND user_id = ?`,
    [req.params.paymentId, req.user!.id]
  );
  if (!payment) {
    res.status(404).json({ error: 'Invoice not found.' });
    return;
  }

  const invoiceNum = payment.invoice_number || `MB-${payment.id.slice(0, 8).toUpperCase()}`;
  const pdf = buildInvoicePdfBuffer({
    invoiceNumber: invoiceNum,
    issuedAt: payment.created_at,
    customerName: req.user!.ownerName || req.user!.kitchenName,
    customerEmail: req.user!.email,
    planTier: payment.plan_tier,
    billingCycle: payment.billing_cycle,
    amountPaise: Number(payment.amount_paise),
    currency: payment.currency,
    paymentId: payment.razorpay_payment_id || 'N/A',
    orderId: payment.razorpay_order_id || payment.razorpay_subscription_id || 'N/A',
    method: payment.method || payment.provider,
    status: payment.status,
    provider: payment.provider,
  });

  const safeName = invoiceNum.replace(/[^A-Za-z0-9_-]/g, '');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}.pdf"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(pdf);
});

router.get('/status', (req: AuthedRequest, res) => {
  const mode = getBillingMode();
  const subscription = ensureUserSubscription(req.user!.id);
  const payments = listUserPayments(req.user!.id);
  const inquiries = queryAll<{
    id: string;
    contact_email: string;
    brands_count: number;
    message: string;
    status: string;
    created_at: string;
  }>(
    `SELECT id, contact_email, brands_count, message, status, created_at
     FROM enterprise_inquiries WHERE user_id = ? ORDER BY created_at DESC LIMIT 5`,
    [req.user!.id]
  );

  res.json({
    mode,
    keyId: mode === 'razorpay' ? env.RAZORPAY_KEY_ID : null,
    plans: Object.values(PLAN_CATALOG),
    subscription,
    payments,
    enterpriseInquiries: inquiries.map((row) => ({
      id: row.id,
      contactEmail: row.contact_email,
      brandsCount: Number(row.brands_count),
      message: row.message,
      status: row.status,
      createdAt: row.created_at,
    })),
  });
});

router.post('/checkout', async (req: AuthedRequest, res) => {
  const schema = z.object({
    planTier: z.enum(['growth']),
    billingCycle: z.enum(['monthly', 'annual']).default('annual'),
  });

  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid checkout request. Only the Growth plan supports self-serve checkout.' });
    return;
  }

  const { planTier, billingCycle } = parsed.data;
  const amountPaise = getPlanAmountPaise(planTier, billingCycle);
  const mode = getBillingMode();
  const subscription = ensureUserSubscription(req.user!.id);
  const paymentRecordId = crypto.randomUUID();
  const invoiceNumber = generateInvoiceNumber();
  const now = new Date().toISOString();

  let checkoutType: 'order' | 'subscription' = 'order';
  let razorpayOrderId: string | null = null;
  let razorpaySubscriptionId: string | null = null;

  try {
    if (mode === 'razorpay') {
      const configuredPlanId =
        billingCycle === 'annual'
          ? env.RAZORPAY_PLAN_GROWTH_ANNUAL
          : env.RAZORPAY_PLAN_GROWTH_MONTHLY;

      if (configuredPlanId) {
        checkoutType = 'subscription';
        const rzpSub = await razorpayApiRequest<{ id: string }>(
          'POST',
          '/v1/subscriptions',
          {
            plan_id: configuredPlanId,
            total_count: billingCycle === 'annual' ? 10 : 120,
            customer_notify: 1,
            notes: {
              userId: req.user!.id,
              planTier,
              billingCycle,
              invoiceNumber,
            },
          }
        );
        razorpaySubscriptionId = rzpSub.id;
      } else {
        checkoutType = 'order';
        const rzpOrder = await razorpayApiRequest<{ id: string }>(
          'POST',
          '/v1/orders',
          {
            amount: amountPaise,
            currency: 'INR',
            receipt: invoiceNumber,
            notes: {
              userId: req.user!.id,
              planTier,
              billingCycle,
            },
          }
        );
        razorpayOrderId = rzpOrder.id;
      }
    } else {
      checkoutType = 'order';
      razorpayOrderId = `order_test_${crypto.randomBytes(6).toString('hex')}`;
    }
  } catch (err) {
    console.error('Razorpay checkout initiation error:', err);
    res.status(502).json({
      error:
        env.NODE_ENV === 'production'
          ? 'Unable to initiate checkout right now. Please try again.'
          : err instanceof Error
            ? err.message
            : 'Unable to initiate Razorpay checkout.',
    });
    return;
  }

  execute(
    `INSERT INTO payment_records
      (id, user_id, subscription_id, provider, plan_tier, billing_cycle, amount_paise, currency, status, razorpay_order_id, razorpay_subscription_id, invoice_number, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'INR', 'created', ?, ?, ?, ?, ?)`,
    [
      paymentRecordId,
      req.user!.id,
      subscription.id,
      mode,
      planTier,
      billingCycle,
      amountPaise,
      razorpayOrderId,
      razorpaySubscriptionId,
      invoiceNumber,
      now,
      now,
    ]
  );

  res.status(201).json({
    mode,
    keyId: mode === 'razorpay' ? env.RAZORPAY_KEY_ID : null,
    checkoutType,
    paymentRecordId,
    invoiceNumber,
    planTier,
    planName: PLAN_CATALOG[planTier].name,
    billingCycle,
    amountPaise,
    currency: 'INR',
    orderId: razorpayOrderId,
    subscriptionId: razorpaySubscriptionId,
    prefill: {
      name: req.user!.ownerName || req.user!.kitchenName,
      email: req.user!.email,
    },
  });
});

router.post('/verify', (req: AuthedRequest, res) => {
  const schema = z.object({
    paymentRecordId: z.string().trim().min(1),
    razorpayPaymentId: z.string().trim().min(1),
    razorpayOrderId: z.string().trim().optional(),
    razorpaySubscriptionId: z.string().trim().optional(),
    razorpaySignature: z.string().trim().min(1),
    method: z.string().trim().max(40).optional(),
  });

  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Incomplete payment verification payload.' });
    return;
  }

  const paymentRow = queryOne<PaymentRecordRow>(
    `SELECT * FROM payment_records WHERE id = ? AND user_id = ?`,
    [parsed.data.paymentRecordId, req.user!.id]
  );

  if (!paymentRow) {
    res.status(404).json({ error: 'Payment record not found.' });
    return;
  }

  // Prevent replay of already-settled payment signatures from extending current_period_end.
  if (paymentRow.status === 'paid') {
    res.json({
      verified: true,
      alreadyProcessed: true,
      user: getUserById(req.user!.id),
      subscription: ensureUserSubscription(req.user!.id),
      payment: paymentRow,
      payments: listUserPayments(req.user!.id),
    });
    return;
  }

  const orderId = parsed.data.razorpayOrderId || paymentRow.razorpay_order_id;
  const subscriptionId = parsed.data.razorpaySubscriptionId || paymentRow.razorpay_subscription_id;

  const valid = verifyRazorpayPaymentSignature({
    orderId,
    subscriptionId,
    paymentId: parsed.data.razorpayPaymentId,
    signature: parsed.data.razorpaySignature,
  });

  if (!valid) {
    markPaymentFailed({
      paymentRow,
      razorpayPaymentId: parsed.data.razorpayPaymentId,
      reason: 'Signature verification failed.',
    });
    res.status(400).json({ error: 'Payment signature verification failed.' });
    return;
  }

  const result = activateSubscriptionFromPayment({
    paymentRow,
    razorpayPaymentId: parsed.data.razorpayPaymentId,
    razorpaySignature: parsed.data.razorpaySignature,
    method: parsed.data.method ?? null,
  });

  res.json({
    verified: true,
    user: getUserById(req.user!.id),
    subscription: result.subscription,
    payment: result.payment,
    payments: listUserPayments(req.user!.id),
  });
});

// Safe test-mode settlement endpoint: disabled in production (unless explicitly allowed) and when live keys exist.
router.post('/test/complete', (req: AuthedRequest, res) => {
  if ((env.NODE_ENV === 'production' && !env.ALLOW_TEST_BILLING) || getBillingMode() !== 'test') {
    res.status(403).json({
      error: 'Test checkout completion is disabled when live Razorpay credentials are configured or in production.',
    });
    return;
  }

  const schema = z.object({
    paymentRecordId: z.string().trim().min(1),
    outcome: z.enum(['paid', 'failed']).default('paid'),
    method: z.enum(['upi', 'card', 'netbanking']).default('upi'),
  });

  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid test checkout payload.' });
    return;
  }

  const paymentRow = queryOne<PaymentRecordRow>(
    `SELECT * FROM payment_records WHERE id = ? AND user_id = ?`,
    [parsed.data.paymentRecordId, req.user!.id]
  );

  if (!paymentRow) {
    res.status(404).json({ error: 'Payment record not found.' });
    return;
  }

  // Prevent replay of already-settled payment signatures from extending current_period_end.
  if (paymentRow.status === 'paid') {
    res.json({
      verified: true,
      alreadyProcessed: true,
      user: getUserById(req.user!.id),
      subscription: ensureUserSubscription(req.user!.id),
      payment: paymentRow,
      payments: listUserPayments(req.user!.id),
    });
    return;
  }

  const simulatedPaymentId = `pay_test_${crypto.randomBytes(6).toString('hex')}`;

  if (parsed.data.outcome === 'failed') {
    const failedPayment = markPaymentFailed({
      paymentRow,
      razorpayPaymentId: simulatedPaymentId,
      reason: `Simulated ${parsed.data.method.toUpperCase()} authorization declined in test mode.`,
    });
    res.json({
      verified: false,
      user: getUserById(req.user!.id),
      subscription: ensureUserSubscription(req.user!.id),
      payment: failedPayment,
      payments: listUserPayments(req.user!.id),
    });
    return;
  }

  const sigMessage = paymentRow.razorpay_subscription_id
    ? `${simulatedPaymentId}|${paymentRow.razorpay_subscription_id}`
    : `${paymentRow.razorpay_order_id}|${simulatedPaymentId}`;
  const signature = computeHmacHex(sigMessage, getSigningSecret());

  if (
    !verifyRazorpayPaymentSignature({
      orderId: paymentRow.razorpay_order_id,
      subscriptionId: paymentRow.razorpay_subscription_id,
      paymentId: simulatedPaymentId,
      signature,
    })
  ) {
    res.status(500).json({ error: 'Internal test signature check failed.' });
    return;
  }

  const result = activateSubscriptionFromPayment({
    paymentRow,
    razorpayPaymentId: simulatedPaymentId,
    razorpaySignature: signature,
    method: parsed.data.method,
  });

  res.json({
    verified: true,
    simulated: true,
    user: getUserById(req.user!.id),
    subscription: result.subscription,
    payment: result.payment,
    payments: listUserPayments(req.user!.id),
  });
});

router.post('/cancel', async (req: AuthedRequest, res) => {
  const schema = z.object({
    immediate: z.boolean().optional().default(false),
  });

  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid cancellation request.' });
    return;
  }

  const sub = ensureUserSubscription(req.user!.id);
  const now = new Date().toISOString();

  if (getBillingMode() === 'razorpay' && sub.razorpaySubscriptionId) {
    try {
      await razorpayApiRequest('POST', `/v1/subscriptions/${sub.razorpaySubscriptionId}/cancel`, {
        cancel_at_cycle_end: parsed.data.immediate ? 0 : 1,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to cancel subscription at Razorpay.',
      });
      return;
    }
  }

  if (parsed.data.immediate || sub.planTier === 'starter') {
    execute(
      `UPDATE subscriptions
       SET plan_tier = 'starter',
           status = 'active',
           amount_paise = 0,
           current_period_end = NULL,
           cancel_at_period_end = 0,
           updated_at = ?
       WHERE id = ?`,
      [now, sub.id],
      true
    );
    execute(
      `UPDATE users SET plan_tier = 'starter', updated_at = ? WHERE id = ?`,
      [now, req.user!.id]
    );
  } else {
    execute(
      `UPDATE subscriptions SET cancel_at_period_end = 1, updated_at = ? WHERE id = ?`,
      [now, sub.id]
    );
  }

  res.json({
    user: getUserById(req.user!.id),
    subscription: ensureUserSubscription(req.user!.id),
  });
});

router.post('/resume', (req: AuthedRequest, res) => {
  const sub = ensureUserSubscription(req.user!.id);
  if (sub.planTier === 'starter') {
    res.status(400).json({ error: 'Starter plan is already active.' });
    return;
  }

  execute(
    `UPDATE subscriptions SET cancel_at_period_end = 0, status = 'active', updated_at = ? WHERE id = ?`,
    [new Date().toISOString(), sub.id]
  );

  res.json({
    subscription: ensureUserSubscription(req.user!.id),
  });
});

router.post('/enterprise-inquiry', (req: AuthedRequest, res) => {
  const schema = z.object({
    contactEmail: z.string().trim().email('Please provide a valid work email.'),
    brandsCount: z.number().int().min(1).max(1000).default(10),
    message: z.string().trim().max(500).optional().default(''),
  });

  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid inquiry details.' });
    return;
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  execute(
    `INSERT INTO enterprise_inquiries (id, user_id, contact_email, brands_count, message, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'received', ?)`,
    [id, req.user!.id, parsed.data.contactEmail, parsed.data.brandsCount, parsed.data.message, now]
  );

  res.status(201).json({
    inquiry: {
      id,
      contactEmail: parsed.data.contactEmail,
      brandsCount: parsed.data.brandsCount,
      message: parsed.data.message,
      status: 'received',
      createdAt: now,
    },
  });
});

// Test-mode webhook simulator: disabled in production (unless explicitly allowed) and when live keys exist.
router.post('/webhooks/simulate', (req: AuthedRequest, res) => {
  if ((env.NODE_ENV === 'production' && !env.ALLOW_TEST_BILLING) || getBillingMode() !== 'test') {
    res.status(403).json({
      error: 'Webhook simulation is only available in local test mode.',
    });
    return;
  }

  const schema = z.object({
    eventType: z.enum(['payment.captured', 'payment.failed']).default('payment.captured'),
    billingCycle: z.enum(['monthly', 'annual']).optional(),
  });

  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid simulated webhook request.' });
    return;
  }

  const latestPayment = queryOne<PaymentRecordRow>(
    `SELECT * FROM payment_records WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`,
    [req.user!.id]
  );

  if (!latestPayment) {
    res.status(404).json({ error: 'Start a Growth checkout first to simulate a Razorpay webhook.' });
    return;
  }

  const cycle: BillingCycle = parsed.data.billingCycle ?? latestPayment.billing_cycle;
  const payload = {
    event: parsed.data.eventType,
    payload: {
      payment: {
        entity: {
          id: latestPayment.razorpay_payment_id || `pay_wh_${crypto.randomBytes(5).toString('hex')}`,
          order_id: latestPayment.razorpay_order_id,
          subscription_id: latestPayment.razorpay_subscription_id,
          amount: latestPayment.amount_paise,
          currency: latestPayment.currency,
          method: latestPayment.method || 'upi',
          error_description:
            parsed.data.eventType === 'payment.failed'
              ? 'Simulated webhook: bank declined UPI collect request.'
              : undefined,
          notes: { billingCycle: cycle },
        },
      },
    },
  };

  const rawBody = JSON.stringify(payload);
  const signature = computeHmacHex(rawBody, getWebhookSecret());
  if (!verifyRazorpayWebhookSignature(rawBody, signature, getWebhookSecret())) {
    res.status(500).json({ error: 'Webhook signature check failed.' });
    return;
  }

  const result = processRazorpayWebhookEvent({
    eventId: `evt_sim_${crypto.randomBytes(6).toString('hex')}`,
    eventType: parsed.data.eventType,
    payload,
    signatureValid: true,
    provider: 'test',
  });

  res.json({
    ok: true,
    simulated: true,
    eventType: parsed.data.eventType,
    ...result,
    user: getUserById(req.user!.id),
    subscription: ensureUserSubscription(req.user!.id),
    payments: listUserPayments(req.user!.id),
  });
});

export default router;
