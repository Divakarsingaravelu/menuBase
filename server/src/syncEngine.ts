import crypto from 'node:crypto';
import {
  execute,
  persistDatabase,
  PLATFORM_KEYS,
  PLATFORM_LABELS,
  queryAll,
  type PlatformKey,
  type PlatformsMap,
  type SyncStatus,
} from './db.js';

export type TriggerSource =
  | 'item_created'
  | 'item_updated'
  | 'stock_toggle'
  | 'manual_retry'
  | 'bulk_sync'
  | 'csv_import'
  | 'webhook_callback';

export function buildDefaultPlatforms(
  nowIso = new Date().toISOString(),
  initialStatus: SyncStatus = 'synced'
): PlatformsMap {
  return PLATFORM_KEYS.reduce((acc, key) => {
    acc[key] = {
      status: initialStatus,
      lastSyncedAt: initialStatus === 'synced' ? nowIso : null,
      lastError: null,
    };
    return acc;
  }, {} as PlatformsMap);
}

export function parsePlatforms(raw: string): PlatformsMap {
  try {
    const parsed = JSON.parse(raw) as Partial<PlatformsMap>;
    const defaults = buildDefaultPlatforms(new Date().toISOString(), 'pending');
    for (const key of PLATFORM_KEYS) {
      if (parsed[key] && typeof parsed[key] === 'object') {
        defaults[key] = {
          status: parsed[key]!.status ?? 'pending',
          lastSyncedAt: parsed[key]!.lastSyncedAt ?? null,
          lastError: parsed[key]!.lastError ?? null,
        };
      }
    }
    return defaults;
  } catch {
    return buildDefaultPlatforms(new Date().toISOString(), 'pending');
  }
}

export function recordSyncLog(params: {
  userId: string;
  brandId: string | null;
  menuItemId: string | null;
  itemName: string;
  platform: PlatformKey;
  status: SyncStatus;
  triggerSource: TriggerSource;
  latencyMs: number;
  message: string;
  payload?: Record<string, unknown>;
  skipPersist?: boolean;
}): void {
  const id = crypto.randomUUID();
  execute(
    `INSERT INTO sync_logs
      (id, user_id, brand_id, menu_item_id, item_name, platform, status, trigger_source, latency_ms, message, payload_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      params.userId,
      params.brandId,
      params.menuItemId,
      params.itemName,
      params.platform,
      params.status,
      params.triggerSource,
      params.latencyMs,
      params.message,
      JSON.stringify(params.payload ?? {}),
      new Date().toISOString(),
    ],
    params.skipPersist ?? false
  );
}

/**
 * Simulates dispatching a menu mutation to Swiggy, Zomato, Uber Eats, and DoorDash.
 * Persists updated platform states and detailed audit log rows.
 * No external delivery-platform network requests are made.
 */
export function dispatchItemSync(params: {
  userId: string;
  brandId: string;
  menuItemId: string;
  itemName: string;
  inStock: boolean;
  price: number;
  triggerSource: TriggerSource;
  forceAllSynced?: boolean;
  deterministic?: boolean;
  targetPlatform?: PlatformKey;
  skipPersist?: boolean;
}): PlatformsMap {
  const row = queryAll<{ platforms_json: string }>(
    `SELECT platforms_json FROM menu_items WHERE id = ? AND user_id = ?`,
    [params.menuItemId, params.userId]
  )[0];

  const nowIso = new Date().toISOString();
  const platforms = row ? parsePlatforms(row.platforms_json) : buildDefaultPlatforms(nowIso, 'pending');
  const targets = params.targetPlatform ? [params.targetPlatform] : PLATFORM_KEYS;

  for (let i = 0; i < targets.length; i++) {
    const platform = targets[i];
    const latency = 95 + Math.floor(Math.random() * 240);

    let outcome: SyncStatus = 'synced';
    if (!params.forceAllSynced && !params.deterministic) {
      // Keep sync realistic: mostly synced, occasional pending state on writes.
      const roll = Math.random();
      if (params.triggerSource === 'item_created' && roll > 0.86) {
        outcome = 'pending';
      } else if (params.triggerSource === 'stock_toggle' && roll > 0.94) {
        outcome = 'pending';
      }
    }

    platforms[platform] = {
      status: outcome,
      lastSyncedAt: outcome === 'synced' ? nowIso : platforms[platform].lastSyncedAt,
      lastError: null,
    };

    const actionWord =
      params.triggerSource === 'stock_toggle'
        ? params.inStock
          ? 'Marked in stock'
          : 'Marked 86 / out of stock'
        : params.triggerSource === 'item_created'
          ? 'Published new item'
          : params.triggerSource === 'csv_import'
            ? 'Imported item via CSV'
            : params.triggerSource === 'manual_retry'
              ? 'Manual retry completed'
              : params.triggerSource === 'bulk_sync'
                ? 'Bulk sync completed'
                : 'Updated item';

    recordSyncLog({
      userId: params.userId,
      brandId: params.brandId,
      menuItemId: params.menuItemId,
      itemName: params.itemName,
      platform,
      status: outcome,
      triggerSource: params.triggerSource,
      latencyMs: latency,
      message: `${PLATFORM_LABELS[platform]} (simulated): ${actionWord} — ${outcome}.`,
      payload: {
        simulated: true,
        inStock: params.inStock,
        price: params.price,
        platform,
      },
      skipPersist: true,
    });
  }

  execute(
    `UPDATE menu_items SET platforms_json = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
    [JSON.stringify(platforms), nowIso, params.menuItemId, params.userId],
    true
  );

  if (!params.skipPersist) {
    persistDatabase();
  }

  return platforms;
}

export interface PlatformSummaryItem {
  platform: PlatformKey;
  label: string;
  synced: number;
  pending: number;
  failed: number;
  total: number;
  lastSyncedAt: string | null;
}

export function getSyncSummary(userId: string, brandId?: string): PlatformSummaryItem[] {
  const rows = brandId
    ? queryAll<{ platforms_json: string }>(
        `SELECT platforms_json FROM menu_items WHERE user_id = ? AND brand_id = ?`,
        [userId, brandId]
      )
    : queryAll<{ platforms_json: string }>(
        `SELECT platforms_json FROM menu_items WHERE user_id = ?`,
        [userId]
      );

  const summary = PLATFORM_KEYS.map<PlatformSummaryItem>((platform) => ({
    platform,
    label: PLATFORM_LABELS[platform],
    synced: 0,
    pending: 0,
    failed: 0,
    total: rows.length,
    lastSyncedAt: null,
  }));

  const map = new Map<PlatformKey, PlatformSummaryItem>(summary.map((s) => [s.platform, s]));

  for (const row of rows) {
    const platforms = parsePlatforms(row.platforms_json);
    for (const key of PLATFORM_KEYS) {
      const entry = map.get(key)!;
      const st = platforms[key];
      entry[st.status] += 1;
      if (st.lastSyncedAt && (!entry.lastSyncedAt || st.lastSyncedAt > entry.lastSyncedAt)) {
        entry.lastSyncedAt = st.lastSyncedAt;
      }
    }
  }

  return summary;
}
