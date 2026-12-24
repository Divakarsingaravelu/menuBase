import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  clearAuthCookie,
  getUserById,
  hashPassword,
  requireAuth,
  setAuthCookie,
  signToken,
  verifyPassword,
  type AuthedRequest,
} from '../auth.js';
import { execute, queryAll, queryOne, slugifyBrand } from '../db.js';
import { env } from '../env.js';
import { logger } from '../logger.js';

const router = Router();

const DUMMY_PASSWORD_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

const registerSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
  ownerName: z.string().trim().max(80).optional().default(''),
  kitchenName: z.string().trim().max(100).optional().default('My Kitchen'),
  currency: z.enum(['₹', '$', '£', '€']).optional().default('₹'),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

const updateProfileSchema = z.object({
  ownerName: z.string().trim().max(80).optional(),
  kitchenName: z.string().trim().min(1).max(100).optional(),
  currency: z.enum(['₹', '$', '£', '€']).optional(),
  autoSync: z.boolean().optional(),
});

router.post('/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const existing = queryOne<{ id: string }>(`SELECT id FROM users WHERE email = ?`, [email]);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const userId = crypto.randomUUID();
  const passwordHash = await hashPassword(parsed.data.password);
  const now = new Date().toISOString();
  const kitchenName = parsed.data.kitchenName || 'My Kitchen';

  execute(
    `INSERT INTO users (id, email, password_hash, owner_name, kitchen_name, currency, plan_tier, auto_sync, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [userId, email, passwordHash, parsed.data.ownerName, kitchenName, parsed.data.currency, 'starter', 1, now, now]
  );

  // Create a starter default brand so the operator can add menu items immediately.
  const defaultBrandId = crypto.randomUUID();
  const defaultBrandSlug = `${slugifyBrand(kitchenName)}-${defaultBrandId.slice(0, 6)}`;
  execute(
    `INSERT INTO brands (id, user_id, name, slug, cuisine, prep_time_mins, is_active, color_accent, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [defaultBrandId, userId, kitchenName, defaultBrandSlug, 'House Kitchen', 20, 1, '#0F766E', now, now]
  );

  const user = getUserById(userId)!;
  const token = signToken(userId, 0);
  setAuthCookie(res, token);
  res.status(201).json({ token, user });
});

router.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid credentials.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const row = queryOne<{ id: string; password_hash: string; token_version?: number }>(
    `SELECT id, password_hash, token_version FROM users WHERE email = ?`,
    [email]
  );

  if (!row) {
    await verifyPassword(parsed.data.password, DUMMY_PASSWORD_HASH);
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const valid = await verifyPassword(parsed.data.password, row.password_hash);
  if (!valid) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const user = getUserById(row.id)!;
  const token = signToken(user.id, Number(row.token_version ?? 0));
  setAuthCookie(res, token);
  res.json({ token, user });
});

router.post('/logout', requireAuth, (req: AuthedRequest, res) => {
  execute(
    `UPDATE users SET token_version = COALESCE(token_version, 0) + 1, updated_at = ? WHERE id = ?`,
    [new Date().toISOString(), req.user!.id]
  );
  clearAuthCookie(res);
  res.json({ ok: true });
});

router.post('/forgot-password', (req, res) => {
  const schema = z.object({ email: z.string().trim().email('Enter a valid email address.') });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid email.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const row = queryOne<{ id: string }>(`SELECT id FROM users WHERE email = ?`, [email]);
  let devResetToken: string | undefined;

  if (row) {
    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    execute(
      `INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), row.id, tokenHash, expiresAt, new Date().toISOString()]
    );
    logger.info('password_reset_issued', { userId: row.id });
    if (env.NODE_ENV !== 'production') {
      devResetToken = rawToken;
    }
  }

  // Always return generic 200 to prevent account enumeration
  res.json({
    ok: true,
    message: 'If an account matches that email, a password reset link has been prepared.',
    ...(devResetToken ? { devResetToken, resetUrl: `/auth?mode=reset&token=${devResetToken}` } : {}),
  });
});

router.post('/reset-password', async (req, res) => {
  const schema = z.object({
    token: z.string().trim().min(16, 'Reset token is required.'),
    password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reset request.' });
    return;
  }

  const tokenHash = crypto.createHash('sha256').update(parsed.data.token).digest('hex');
  const resetRow = queryOne<{ id: string; user_id: string; expires_at: string; used_at: string | null }>(
    `SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?`,
    [tokenHash]
  );

  if (!resetRow || resetRow.used_at || new Date(resetRow.expires_at).getTime() < Date.now()) {
    res.status(400).json({ error: 'Reset link is invalid or has expired.' });
    return;
  }

  const now = new Date().toISOString();
  const newHash = await hashPassword(parsed.data.password);
  execute(
    `UPDATE users SET password_hash = ?, token_version = COALESCE(token_version, 0) + 1, updated_at = ? WHERE id = ?`,
    [newHash, now, resetRow.user_id],
    true
  );
  execute(`UPDATE password_resets SET used_at = ? WHERE id = ?`, [now, resetRow.id]);
  clearAuthCookie(res);
  res.json({ ok: true, message: 'Password updated. Please sign in with your new password.' });
});

router.get('/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

router.patch('/me', requireAuth, (req: AuthedRequest, res) => {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update.' });
    return;
  }

  const current = req.user!;
  const now = new Date().toISOString();

  execute(
    `UPDATE users
     SET owner_name = ?, kitchen_name = ?, currency = ?, auto_sync = ?, updated_at = ?
     WHERE id = ?`,
    [
      parsed.data.ownerName ?? current.ownerName,
      parsed.data.kitchenName ?? current.kitchenName,
      parsed.data.currency ?? current.currency,
      parsed.data.autoSync !== undefined ? (parsed.data.autoSync ? 1 : 0) : current.autoSync ? 1 : 0,
      now,
      current.id,
    ]
  );

  res.json({ user: getUserById(current.id) });
});

router.get('/backup', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const brands = queryAll(`SELECT * FROM brands WHERE user_id = ?`, [userId]);
  const menuItems = queryAll(`SELECT * FROM menu_items WHERE user_id = ?`, [userId]);
  const syncLogs = queryAll(
    `SELECT * FROM sync_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 500`,
    [userId]
  );
  const subscriptions = queryAll(`SELECT * FROM subscriptions WHERE user_id = ?`, [userId]);
  const payments = queryAll(
    `SELECT id, user_id, subscription_id, provider, plan_tier, billing_cycle, amount_paise, currency, status, razorpay_order_id, razorpay_subscription_id, razorpay_payment_id, method, invoice_number, failure_reason, created_at, updated_at
     FROM payment_records WHERE user_id = ? ORDER BY created_at DESC`,
    [userId]
  );

  res.setHeader('Content-Disposition', 'attachment; filename="menubase-backup.json"');
  res.json({
    exportedAt: new Date().toISOString(),
    version: '1.0',
    user: req.user,
    brands,
    menuItems,
    syncLogs,
    subscriptions,
    payments,
  });
});

export default router;
