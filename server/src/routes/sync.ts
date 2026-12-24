import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthedRequest } from '../auth.js';
import {
  execute,
  persistDatabase,
  PLATFORM_KEYS,
  PLATFORM_LABELS,
  queryAll,
  queryOne,
  type PlatformKey,
} from '../db.js';
import { dispatchItemSync, getSyncSummary, parsePlatforms, recordSyncLog } from '../syncEngine.js';

const router = Router();
router.use(requireAuth);

interface SyncLogRow {
  id: string;
  user_id: string;
  brand_id: string | null;
  menu_item_id: string | null;
  item_name: string;
  platform: PlatformKey;
  status: 'synced' | 'pending' | 'failed';
  trigger_source: string;
  latency_ms: number;
  message: string;
  payload_json: string;
  created_at: string;
}

function assertOwnedBrand(userId: string, brandId?: string): boolean {
  if (!brandId) return true;
  const owned = queryOne<{ id: string }>(
    `SELECT id FROM brands WHERE id = ? AND user_id = ?`,
    [brandId, userId]
  );
  return Boolean(owned);
}

router.get('/summary', (req: AuthedRequest, res) => {
  const brandId = typeof req.query.brandId === 'string' && req.query.brandId.trim() ? req.query.brandId.trim() : undefined;
  if (!assertOwnedBrand(req.user!.id, brandId)) {
    res.status(404).json({ error: 'Kitchen brand not found.' });
    return;
  }
  res.json({
    platforms: getSyncSummary(req.user!.id, brandId),
    simulated: true,
  });
});

router.get('/logs', (req: AuthedRequest, res) => {
  const platform = typeof req.query.platform === 'string' ? req.query.platform.trim() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const brandId = typeof req.query.brandId === 'string' ? req.query.brandId.trim() : '';
  if (brandId && !assertOwnedBrand(req.user!.id, brandId)) {
    res.status(404).json({ error: 'Kitchen brand not found.' });
    return;
  }
  const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 60));

  const conditions = ['user_id = ?'];
  const params: Array<string | number> = [req.user!.id];

  if (platform && (PLATFORM_KEYS as string[]).includes(platform)) {
    conditions.push('platform = ?');
    params.push(platform);
  }
  if (status && ['synced', 'pending', 'failed'].includes(status)) {
    conditions.push('status = ?');
    params.push(status);
  }
  if (brandId) {
    conditions.push('brand_id = ?');
    params.push(brandId);
  }

  params.push(limit);

  const rows = queryAll<SyncLogRow>(
    `SELECT * FROM sync_logs WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC LIMIT ?`,
    params
  );

  res.json({
    logs: rows.map((r) => ({
      id: r.id,
      brandId: r.brand_id,
      menuItemId: r.menu_item_id,
      itemName: r.item_name,
      platform: r.platform,
      platformLabel: PLATFORM_LABELS[r.platform] ?? r.platform,
      status: r.status,
      triggerSource: r.trigger_source,
      latencyMs: r.latency_ms,
      message: r.message,
      payload: (() => {
        try {
          return JSON.parse(r.payload_json);
        } catch {
          return {};
        }
      })(),
      createdAt: r.created_at,
    })),
    simulated: true,
  });
});

router.post('/retry', (req: AuthedRequest, res) => {
  const schema = z.object({
    platform: z.enum(['swiggy', 'zomato', 'uber_eats', 'doordash']).optional(),
    brandId: z.string().trim().optional(),
    menuItemId: z.string().trim().optional(),
  });

  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid sync retry request.' });
    return;
  }

  const { platform, brandId, menuItemId } = parsed.data;
  if (brandId && !assertOwnedBrand(req.user!.id, brandId)) {
    res.status(404).json({ error: 'Kitchen brand not found.' });
    return;
  }

  const conditions = ['user_id = ?'];
  const params: string[] = [req.user!.id];

  if (brandId) {
    conditions.push('brand_id = ?');
    params.push(brandId);
  }
  if (menuItemId) {
    conditions.push('id = ?');
    params.push(menuItemId);
  }

  const rows = queryAll<{
    id: string;
    brand_id: string;
    name: string;
    in_stock: number;
    price: number;
    platforms_json: string;
  }>(`SELECT id, brand_id, name, in_stock, price, platforms_json FROM menu_items WHERE ${conditions.join(' AND ')}`, params);

  let retriedCount = 0;

  for (const row of rows) {
    const platforms = parsePlatforms(row.platforms_json);
    const targets = platform ? [platform] : PLATFORM_KEYS;

    for (const p of targets) {
      if (platforms[p].status !== 'synced' || menuItemId) {
        dispatchItemSync({
          userId: req.user!.id,
          brandId: row.brand_id,
          menuItemId: row.id,
          itemName: row.name,
          inStock: Boolean(row.in_stock),
          price: Number(row.price),
          triggerSource: platform ? 'manual_retry' : 'bulk_sync',
          targetPlatform: p,
          forceAllSynced: true,
          skipPersist: true,
        });
        retriedCount += 1;
      }
    }
  }

  persistDatabase();

  const updatedItems = queryAll<{
    id: string;
    user_id: string;
    brand_id: string;
    name: string;
    description: string;
    price: number;
    category: string;
    image: string;
    in_stock: number;
    platforms_json: string;
    created_at: string;
    updated_at: string;
  }>(
    brandId
      ? `SELECT * FROM menu_items WHERE user_id = ? AND brand_id = ? ORDER BY updated_at DESC`
      : `SELECT * FROM menu_items WHERE user_id = ? ORDER BY updated_at DESC`,
    brandId ? [req.user!.id, brandId] : [req.user!.id]
  );

  res.json({
    retriedCount,
    simulated: true,
    platform: platform ?? 'all',
    summary: getSyncSummary(req.user!.id, brandId),
    items: updatedItems.map((r) => ({
      id: r.id,
      userId: r.user_id,
      brandId: r.brand_id,
      name: r.name,
      description: r.description,
      price: Number(r.price),
      category: r.category,
      image: r.image,
      inStock: Boolean(r.in_stock),
      platforms: parsePlatforms(r.platforms_json),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })),
  });
});

// Simulates receiving an inbound webhook callback from a delivery platform for testing sync recovery UI.
router.post('/webhooks/simulate', (req: AuthedRequest, res) => {
  const schema = z.object({
    platform: z.enum(['swiggy', 'zomato', 'uber_eats', 'doordash']),
    outcome: z.enum(['synced', 'pending', 'failed']).default('failed'),
    brandId: z.string().trim().optional(),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid webhook simulation payload.' });
    return;
  }

  const row = queryAll<{
    id: string;
    brand_id: string;
    name: string;
    in_stock: number;
    price: number;
    platforms_json: string;
  }>(
    parsed.data.brandId
      ? `SELECT id, brand_id, name, in_stock, price, platforms_json FROM menu_items WHERE user_id = ? AND brand_id = ? ORDER BY RANDOM() LIMIT 1`
      : `SELECT id, brand_id, name, in_stock, price, platforms_json FROM menu_items WHERE user_id = ? ORDER BY RANDOM() LIMIT 1`,
    parsed.data.brandId ? [req.user!.id, parsed.data.brandId] : [req.user!.id]
  )[0];

  if (!row) {
    res.status(404).json({ error: 'Add a menu item first to simulate a webhook event.' });
    return;
  }

  const platforms = parsePlatforms(row.platforms_json);
  const nowIso = new Date().toISOString();
  platforms[parsed.data.platform] = {
    status: parsed.data.outcome,
    lastSyncedAt: parsed.data.outcome === 'synced' ? nowIso : platforms[parsed.data.platform].lastSyncedAt,
    lastError:
      parsed.data.outcome === 'failed'
        ? `Simulated ${PLATFORM_LABELS[parsed.data.platform]} webhook reported catalog mismatch.`
        : null,
  };

  execute(
    `UPDATE menu_items SET platforms_json = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
    [JSON.stringify(platforms), nowIso, row.id, req.user!.id],
    true
  );

  recordSyncLog({
    userId: req.user!.id,
    brandId: row.brand_id,
    menuItemId: row.id,
    itemName: row.name,
    platform: parsed.data.platform,
    status: parsed.data.outcome,
    triggerSource: 'webhook_callback',
    latencyMs: 145,
    message: `Inbound simulated webhook: ${PLATFORM_LABELS[parsed.data.platform]} reported "${parsed.data.outcome}" for ${row.name}.`,
    payload: { simulated: true, webhook: true, outcome: parsed.data.outcome },
  });

  res.json({
    simulated: true,
    itemName: row.name,
    platform: parsed.data.platform,
    outcome: parsed.data.outcome,
    summary: getSyncSummary(req.user!.id, parsed.data.brandId),
  });
});

export default router;
