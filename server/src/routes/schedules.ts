import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthedRequest } from '../auth.js';
import { execute, queryAll, queryOne } from '../db.js';

const router = Router();
router.use(requireAuth);

const hhMm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour HH:MM format.');

interface ScheduleRow {
  id: string;
  user_id: string;
  brand_id: string | null;
  category: string;
  start_time: string;
  end_time: string;
  enabled: number;
  updated_at: string;
}

router.get('/', (req: AuthedRequest, res) => {
  const rows = queryAll<ScheduleRow>(
    `SELECT * FROM category_schedules WHERE user_id = ? ORDER BY category ASC`,
    [req.user!.id]
  );
  res.json({
    schedules: rows.map((r) => ({
      id: r.id,
      brandId: r.brand_id,
      category: r.category,
      startTime: r.start_time,
      endTime: r.end_time,
      enabled: Boolean(r.enabled),
      updatedAt: r.updated_at,
    })),
  });
});

router.put('/', (req: AuthedRequest, res) => {
  const schema = z.object({
    brandId: z.string().trim().nullable().optional(),
    category: z.string().trim().min(1).max(50),
    startTime: hhMm,
    endTime: hhMm,
    enabled: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid daypart schedule.' });
    return;
  }

  const brandId = parsed.data.brandId || null;
  if (brandId) {
    const owned = queryOne<{ id: string }>(
      `SELECT id FROM brands WHERE id = ? AND user_id = ?`,
      [brandId, req.user!.id]
    );
    if (!owned) {
      res.status(404).json({ error: 'Kitchen brand not found.' });
      return;
    }
  }

  const existing = queryOne<{ id: string }>(
    brandId
      ? `SELECT id FROM category_schedules WHERE user_id = ? AND brand_id = ? AND category = ?`
      : `SELECT id FROM category_schedules WHERE user_id = ? AND brand_id IS NULL AND category = ?`,
    brandId ? [req.user!.id, brandId, parsed.data.category] : [req.user!.id, parsed.data.category]
  );

  const now = new Date().toISOString();
  if (existing) {
    execute(
      `UPDATE category_schedules SET start_time = ?, end_time = ?, enabled = ?, updated_at = ? WHERE id = ?`,
      [parsed.data.startTime, parsed.data.endTime, parsed.data.enabled ? 1 : 0, now, existing.id]
    );
  } else {
    execute(
      `INSERT INTO category_schedules (id, user_id, brand_id, category, start_time, end_time, enabled, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        req.user!.id,
        brandId,
        parsed.data.category,
        parsed.data.startTime,
        parsed.data.endTime,
        parsed.data.enabled ? 1 : 0,
        now,
      ]
    );
  }

  const rows = queryAll<ScheduleRow>(
    `SELECT * FROM category_schedules WHERE user_id = ? ORDER BY category ASC`,
    [req.user!.id]
  );
  res.json({
    schedules: rows.map((r) => ({
      id: r.id,
      brandId: r.brand_id,
      category: r.category,
      startTime: r.start_time,
      endTime: r.end_time,
      enabled: Boolean(r.enabled),
      updatedAt: r.updated_at,
    })),
  });
});

export default router;
