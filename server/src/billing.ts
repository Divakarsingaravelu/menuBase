import crypto from 'node:crypto';
import { execute, queryAll, queryOne } from './db.js';
import { env } from './env.js';

export type PlanTier = 'starter' | 'growth' | 'enterprise';
export type BillingCycle = 'monthly' | 'annual';
export type BillingMode = 'razorpay' | 'test';
export type SubscriptionStatus = 'active' | 'pending' | 'cancelled' | 'past_due';
export type PaymentStatus = 'created' | 'paid' | 'failed' | 'refunded';

export interface PlanDefinition {
  id: PlanTier;
  name: string;
  subtitle: string;
  monthlyPriceInr: number | null;
  annualMonthlyPriceInr: number | null;
  monthlyAmountPaise: number | null;
  annualTotalAmountPaise: number | null;
  brandLimit: number | null;
  itemLimit: number | null;
  features: string[];
}

export const PLAN_CATALOG: Record<PlanTier, PlanDefinition> = {
  starter: {
    id: 'starter',
    name: 'Starter',
    subtitle: 'For independent kitchens testing one consolidated menu board.',
    monthlyPriceInr: 0,
    annualMonthlyPriceInr: 0,
    monthlyAmountPaise: 0,
    annualTotalAmountPaise: 0,
    brandLimit: 1,
    itemLimit: 50,
    features: [
      '1 virtual brand & kitchen board',
      'Up to 50 menu items with CRUD',
      'Optimistic 86 / in-stock toggling',
      'Simulated channel statuses',
    ],
  },
  growth: {
    id: 'growth',
    name: 'Growth',
    subtitle: 'For multi-brand cloud kitchens running daily service across platforms.',
    monthlyPriceInr: 2499,
    annualMonthlyPriceInr: 1999,
    monthlyAmountPaise: 249900,
    annualTotalAmountPaise: 2398800,
    brandLimit: 5,
    itemLimit: null,
    features: [
      'Up to 5 virtual brands',
      'Unlimited menu items & categories',
      'Sync audit logs & webhook simulator',
      'Bulk CSV import & export',
      'Description enhancer workbench',
    ],
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    subtitle: 'For commissaries and multi-city groups connecting live POS feeds.',
    monthlyPriceInr: null,
    annualMonthlyPriceInr: null,
    monthlyAmountPaise: null,
    annualTotalAmountPaise: null,
    brandLimit: null,
    itemLimit: null,
    features: [
      'Unlimited locations & brands',
      'Custom delivery-partner adapters',
      'Role-based kitchen permissions',
      'Dedicated onboarding & SLA',
    ],
  },
};

const TEST_SIGNING_SECRET =
  env.NODE_ENV === 'production' && !env.ALLOW_TEST_BILLING
    ? ''
    : crypto.randomBytes(32).toString('hex');

export function getBillingMode(): BillingMode {
  return env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET ? 'razorpay' : 'test';
}

export function getSigningSecret(): string {
  return getBillingMode() === 'razorpay' ? env.RAZORPAY_KEY_SECRET : TEST_SIGNING_SECRET;
}

export function getWebhookSecret(): string {
  return getBillingMode() === 'razorpay' ? env.RAZORPAY_WEBHOOK_SECRET : TEST_SIGNING_SECRET;
}

export function getPlanAmountPaise(planTier: PlanTier, billingCycle: BillingCycle): number {
  const def = PLAN_CATALOG[planTier];
  if (planTier === 'starter') return 0;
  if (planTier === 'growth') {
    return billingCycle === 'annual' ? def.annualTotalAmountPaise! : def.monthlyAmountPaise!;
  }
  throw new Error('Enterprise pricing is custom and requires an inquiry.');
}

export function computeHmacHex(payload: string | Buffer, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

function safeHexEqual(expected: string, provided: string): boolean {
  if (!expected || !provided) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifyRazorpayPaymentSignature(params: {
  orderId?: string | null;
  subscriptionId?: string | null;
  paymentId: string;
  signature: string;
  secret?: string;
}): boolean {
  const secret = params.secret ?? getSigningSecret();
  if (!secret || !params.paymentId || !params.signature) return false;

  const message = params.subscriptionId
    ? `${params.paymentId}|${params.subscriptionId}`
    : params.orderId
      ? `${params.orderId}|${params.paymentId}`
      : '';

  if (!message) return false;
  const expected = computeHmacHex(message, secret);
  return safeHexEqual(expected, params.signature);
}

export function verifyRazorpayWebhookSignature(
  rawBody: Buffer | string,
  signature: string,
  secret?: string
): boolean {
  const resolved = secret ?? getWebhookSecret();
  if (!resolved || !signature) return false;
  const expected = computeHmacHex(rawBody, resolved);
  return safeHexEqual(expected, signature);
}

export function generateInvoiceNumber(): string {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `MB-${year}-${suffix}`;
}

export function computePeriodEnd(startIso: string, billingCycle: BillingCycle): string {
  const date = new Date(startIso);
  if (billingCycle === 'annual') {
    date.setFullYear(date.getFullYear() + 1);
  } else {
    date.setMonth(date.getMonth() + 1);
  }
  return date.toISOString();
}

export interface SubscriptionDTO {
  id: string;
  userId: string;
  planTier: PlanTier;
  billingCycle: BillingCycle;
  status: SubscriptionStatus;
  provider: BillingMode;
  razorpaySubscriptionId: string | null;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  amountPaise: number;
  currency: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecordDTO {
  id: string;
  userId: string;
  subscriptionId: string | null;
  provider: BillingMode;
  planTier: PlanTier;
  billingCycle: BillingCycle;
  amountPaise: number;
  currency: string;
  status: PaymentStatus;
  razorpayOrderId: string | null;
  razorpaySubscriptionId: string | null;
  razorpayPaymentId: string | null;
  method: string | null;
  invoiceNumber: string | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
}

interface SubscriptionRow {
  id: string;
  user_id: string;
  plan_tier: PlanTier;
  billing_cycle: BillingCycle;
  status: SubscriptionStatus;
  provider: BillingMode;
  razorpay_subscription_id: string | null;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  amount_paise: number;
  currency: string;
  current_period_start: string | null;
  current_period_end: string | null;
  cancel_at_period_end: number;
  created_at: string;
  updated_at: string;
}

interface PaymentRow {
  id: string;
  user_id: string;
  subscription_id: string | null;
  provider: BillingMode;
  plan_tier: PlanTier;
  billing_cycle: BillingCycle;
  amount_paise: number;
  currency: string;
  status: PaymentStatus;
  razorpay_order_id: string | null;
  razorpay_subscription_id: string | null;
  razorpay_payment_id: string | null;
  razorpay_signature?: string | null;
  method: string | null;
  invoice_number: string | null;
  failure_reason: string | null;
  created_at: string;
  updated_at: string;
}

export function mapSubscriptionRow(row: SubscriptionRow): SubscriptionDTO {
  return {
    id: row.id,
    userId: row.user_id,
    planTier: row.plan_tier,
    billingCycle: row.billing_cycle,
    status: row.status,
    provider: row.provider,
    razorpaySubscriptionId: row.razorpay_subscription_id,
    razorpayOrderId: row.razorpay_order_id,
    razorpayPaymentId: row.razorpay_payment_id,
    amountPaise: Number(row.amount_paise),
    currency: row.currency,
    currentPeriodStart: row.current_period_start,
    currentPeriodEnd: row.current_period_end,
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapPaymentRow(row: PaymentRow): PaymentRecordDTO {
  return {
    id: row.id,
    userId: row.user_id,
    subscriptionId: row.subscription_id,
    provider: row.provider,
    planTier: row.plan_tier,
    billingCycle: row.billing_cycle,
    amountPaise: Number(row.amount_paise),
    currency: row.currency,
    status: row.status,
    razorpayOrderId: row.razorpay_order_id,
    razorpaySubscriptionId: row.razorpay_subscription_id,
    razorpayPaymentId: row.razorpay_payment_id,
    method: row.method,
    invoiceNumber: row.invoice_number,
    failureReason: row.failure_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function ensureUserSubscription(userId: string): SubscriptionDTO {
  const existing = queryOne<SubscriptionRow>(
    `SELECT * FROM subscriptions WHERE user_id = ?`,
    [userId]
  );
  if (existing) {
    return mapSubscriptionRow(existing);
  }

  const userRow = queryOne<{ plan_tier: PlanTier }>(
    `SELECT plan_tier FROM users WHERE id = ?`,
    [userId]
  );
  const tier: PlanTier = userRow?.plan_tier ?? 'starter';
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const amount = tier === 'growth' ? PLAN_CATALOG.growth.monthlyAmountPaise! : 0;

  execute(
    `INSERT INTO subscriptions
      (id, user_id, plan_tier, billing_cycle, status, provider, amount_paise, currency, current_period_start, current_period_end, cancel_at_period_end, created_at, updated_at)
     VALUES (?, ?, ?, 'monthly', 'active', ?, ?, 'INR', ?, ?, 0, ?, ?)`,
    [
      id,
      userId,
      tier,
      getBillingMode(),
      amount,
      now,
      tier === 'growth' ? computePeriodEnd(now, 'monthly') : null,
      now,
      now,
    ]
  );

  return mapSubscriptionRow(
    queryOne<SubscriptionRow>(`SELECT * FROM subscriptions WHERE id = ?`, [id])!
  );
}

export function listUserPayments(userId: string): PaymentRecordDTO[] {
  const rows = queryAll<PaymentRow>(
    `SELECT * FROM payment_records WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`,
    [userId]
  );
  return rows.map(mapPaymentRow);
}

export interface QuotaCheckResult {
  allowed: boolean;
  planTier: PlanTier;
  current: number;
  limit: number | null;
  adding: number;
  resource: 'brands' | 'items';
  message?: string;
}

export function getUserPlanTier(userId: string): PlanTier {
  const row = queryOne<{ plan_tier: PlanTier }>(
    `SELECT plan_tier FROM users WHERE id = ?`,
    [userId]
  );
  const tier = row?.plan_tier;
  return tier && tier in PLAN_CATALOG ? tier : 'starter';
}

export function checkBrandQuota(userId: string, adding = 1): QuotaCheckResult {
  const planTier = getUserPlanTier(userId);
  const limit = PLAN_CATALOG[planTier].brandLimit;
  const countRow = queryOne<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM brands WHERE user_id = ?`,
    [userId]
  );
  const current = Number(countRow?.cnt ?? 0);
  const allowed = limit === null || current + adding <= limit;

  return {
    allowed,
    planTier,
    current,
    limit,
    adding,
    resource: 'brands',
    message: allowed
      ? undefined
      : `Your ${PLAN_CATALOG[planTier].name} plan supports up to ${limit} virtual brand${limit === 1 ? '' : 's'} (currently ${current}). Upgrade in Settings → Billing to add more.`,
  };
}

export function checkItemQuota(userId: string, adding = 1): QuotaCheckResult {
  const planTier = getUserPlanTier(userId);
  const limit = PLAN_CATALOG[planTier].itemLimit;
  const countRow = queryOne<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM menu_items WHERE user_id = ?`,
    [userId]
  );
  const current = Number(countRow?.cnt ?? 0);
  const allowed = limit === null || current + adding <= limit;

  return {
    allowed,
    planTier,
    current,
    limit,
    adding,
    resource: 'items',
    message: allowed
      ? undefined
      : `Your ${PLAN_CATALOG[planTier].name} plan supports up to ${limit} menu items (currently ${current}, adding ${adding}). Upgrade to Growth for unlimited items.`,
  };
}

export function getUserQuotaUsage(userId: string) {
  const planTier = getUserPlanTier(userId);
  const def = PLAN_CATALOG[planTier];
  const brands = checkBrandQuota(userId, 0);
  const items = checkItemQuota(userId, 0);
  return {
    planTier,
    planName: def.name,
    brands: { used: brands.current, limit: brands.limit },
    items: { used: items.current, limit: items.limit },
  };
}

export async function razorpayApiRequest<T>(
  method: 'GET' | 'POST',
  path: string,
  body?: Record<string, unknown>
): Promise<T> {
  const authHeader = Buffer.from(
    `${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`,
    'utf8'
  ).toString('base64');

  const response = await fetch(`https://api.razorpay.com${path}`, {
    method,
    headers: {
      Authorization: `Basic ${authHeader}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = (await response.json().catch(() => ({}))) as {
    error?: { description?: string; code?: string };
  };
  if (!response.ok) {
    throw new Error(data.error?.description || `Razorpay API error (${response.status}).`);
  }

  return data as T;
}

export function activateSubscriptionFromPayment(params: {
  paymentRow: PaymentRow;
  razorpayPaymentId: string;
  razorpaySignature: string | null;
  method?: string | null;
}): { subscription: SubscriptionDTO; payment: PaymentRecordDTO } {
  const now = new Date().toISOString();
  const periodEnd = computePeriodEnd(now, params.paymentRow.billing_cycle);
  const sub = ensureUserSubscription(params.paymentRow.user_id);

  execute(
    `UPDATE payment_records
     SET status = 'paid',
         razorpay_payment_id = ?,
         razorpay_signature = ?,
         method = COALESCE(?, method),
         failure_reason = NULL,
         updated_at = ?
     WHERE id = ?`,
    [
      params.razorpayPaymentId,
      params.razorpaySignature,
      params.method ?? null,
      now,
      params.paymentRow.id,
    ],
    true
  );

  execute(
    `UPDATE subscriptions
     SET plan_tier = ?,
         billing_cycle = ?,
         status = 'active',
         provider = ?,
         razorpay_subscription_id = COALESCE(?, razorpay_subscription_id),
         razorpay_order_id = COALESCE(?, razorpay_order_id),
         razorpay_payment_id = ?,
         amount_paise = ?,
         currency = ?,
         current_period_start = ?,
         current_period_end = ?,
         cancel_at_period_end = 0,
         updated_at = ?
     WHERE id = ?`,
    [
      params.paymentRow.plan_tier,
      params.paymentRow.billing_cycle,
      params.paymentRow.provider,
      params.paymentRow.razorpay_subscription_id,
      params.paymentRow.razorpay_order_id,
      params.razorpayPaymentId,
      params.paymentRow.amount_paise,
      params.paymentRow.currency,
      now,
      periodEnd,
      now,
      sub.id,
    ],
    true
  );

  execute(
    `UPDATE users SET plan_tier = ?, updated_at = ? WHERE id = ?`,
    [params.paymentRow.plan_tier, now, params.paymentRow.user_id]
  );

  return {
    subscription: mapSubscriptionRow(
      queryOne<SubscriptionRow>(`SELECT * FROM subscriptions WHERE id = ?`, [sub.id])!
    ),
    payment: mapPaymentRow(
      queryOne<PaymentRow>(`SELECT * FROM payment_records WHERE id = ?`, [params.paymentRow.id])!
    ),
  };
}

export function markPaymentFailed(params: {
  paymentRow: PaymentRow;
  razorpayPaymentId?: string | null;
  reason: string;
}): PaymentRecordDTO {
  const now = new Date().toISOString();
  execute(
    `UPDATE payment_records
     SET status = 'failed',
         razorpay_payment_id = COALESCE(?, razorpay_payment_id),
         failure_reason = ?,
         updated_at = ?
     WHERE id = ?`,
    [params.razorpayPaymentId ?? null, params.reason, now, params.paymentRow.id]
  );

  return mapPaymentRow(
    queryOne<PaymentRow>(`SELECT * FROM payment_records WHERE id = ?`, [params.paymentRow.id])!
  );
}

export function processRazorpayWebhookEvent(params: {
  eventId: string;
  eventType: string;
  payload: Record<string, unknown>;
  signatureValid: boolean;
  provider: BillingMode;
}): { duplicate: boolean; handled: boolean; action: string } {
  const existing = queryOne<{ id: string }>(
    `SELECT id FROM webhook_events WHERE event_id = ?`,
    [params.eventId]
  );
  if (existing) {
    return { duplicate: true, handled: false, action: 'ignored_duplicate' };
  }

  const nestedPayload = (params.payload.payload ?? {}) as Record<string, unknown>;
  const paymentEntity = ((nestedPayload.payment as { entity?: Record<string, unknown> } | undefined)?.entity ??
    {}) as Record<string, unknown>;
  const subscriptionEntity = ((nestedPayload.subscription as { entity?: Record<string, unknown> } | undefined)
    ?.entity ?? {}) as Record<string, unknown>;

  const orderId = typeof paymentEntity.order_id === 'string' ? paymentEntity.order_id : null;
  const subscriptionId =
    typeof subscriptionEntity.id === 'string'
      ? subscriptionEntity.id
      : typeof paymentEntity.subscription_id === 'string'
        ? paymentEntity.subscription_id
        : null;
  const paymentId = typeof paymentEntity.id === 'string' ? paymentEntity.id : null;
  const method = typeof paymentEntity.method === 'string' ? paymentEntity.method : null;
  const errorDescription =
    typeof paymentEntity.error_description === 'string'
      ? paymentEntity.error_description
      : 'Payment failed at gateway.';

  let paymentRow: PaymentRow | null = null;
  if (orderId) {
    paymentRow = queryOne<PaymentRow>(
      `SELECT * FROM payment_records WHERE razorpay_order_id = ? ORDER BY created_at DESC LIMIT 1`,
      [orderId]
    );
  }
  if (!paymentRow && subscriptionId) {
    paymentRow = queryOne<PaymentRow>(
      `SELECT * FROM payment_records WHERE razorpay_subscription_id = ? ORDER BY created_at DESC LIMIT 1`,
      [subscriptionId]
    );
  }

  let handled = false;
  let action = 'unhandled_event';
  let userId: string | null = paymentRow?.user_id ?? null;

  if (
    paymentRow &&
    (params.eventType === 'payment.captured' ||
      params.eventType === 'subscription.activated' ||
      params.eventType === 'subscription.charged')
  ) {
    const paidAmount = paymentEntity.amount !== undefined ? Number(paymentEntity.amount) : paymentRow.amount_paise;
    const paidCurrency =
      typeof paymentEntity.currency === 'string' && paymentEntity.currency
        ? paymentEntity.currency
        : paymentRow.currency;

    if (paidAmount !== paymentRow.amount_paise || paidCurrency !== paymentRow.currency) {
      action = 'amount_currency_mismatch';
      handled = false;
    } else if (paymentRow.status !== 'paid') {
      activateSubscriptionFromPayment({
        paymentRow,
        razorpayPaymentId: paymentId || paymentRow.razorpay_payment_id || `pay_wh_${crypto.randomBytes(4).toString('hex')}`,
        razorpaySignature: paymentRow.razorpay_signature ?? null,
        method,
      });
      action = 'activated_subscription';
      handled = true;
    } else {
      action = 'already_paid';
      handled = true;
    }
  } else if (paymentRow && params.eventType === 'payment.failed') {
    if (paymentRow.status !== 'paid') {
      markPaymentFailed({
        paymentRow,
        razorpayPaymentId: paymentId,
        reason: errorDescription,
      });
      action = 'marked_payment_failed';
    } else {
      action = 'ignored_after_paid';
    }
    handled = true;
  } else if (subscriptionId && (params.eventType === 'subscription.cancelled' || params.eventType === 'subscription.halted')) {
    const subRow = queryOne<SubscriptionRow>(
      `SELECT * FROM subscriptions WHERE razorpay_subscription_id = ?`,
      [subscriptionId]
    );
    if (subRow) {
      userId = subRow.user_id;
      const now = new Date().toISOString();
      const nextStatus: SubscriptionStatus =
        params.eventType === 'subscription.halted' ? 'past_due' : 'cancelled';
      execute(
        `UPDATE subscriptions SET status = ?, cancel_at_period_end = 1, updated_at = ? WHERE id = ?`,
        [nextStatus, now, subRow.id],
        true
      );
      if (nextStatus === 'cancelled') {
        execute(
          `UPDATE users SET plan_tier = 'starter', updated_at = ? WHERE id = ?`,
          [now, subRow.user_id]
        );
      }
      handled = true;
      action = `subscription_${nextStatus}`;
    }
  }

  execute(
    `INSERT INTO webhook_events (id, event_id, event_type, provider, user_id, signature_valid, payload_json, processed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      crypto.randomUUID(),
      params.eventId,
      params.eventType,
      params.provider,
      userId,
      params.signatureValid ? 1 : 0,
      JSON.stringify(params.payload),
      new Date().toISOString(),
    ]
  );

  return { duplicate: false, handled, action };
}
