import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthedRequest } from '../auth.js';
import { checkBrandQuota, getUserQuotaUsage } from '../billing.js';
import { execute, queryAll, queryOne, slugifyBrand } from '../db.js';

const router = Router();
router.use(requireAuth);

interface BrandRow {
  id: string;
  user_id: string;
  name: string;
  slug?: string | null;
  cuisine: string;
  prep_time_mins: number;
  is_active: number;
  color_accent: string;
  created_at: string;
  updated_at: string;
  item_count?: number;
}

function mapBrand(row: BrandRow) {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    slug: row.slug || `${slugifyBrand(row.name)}-${row.id.slice(0, 6)}`,
    cuisine: row.cuisine,
    prepTimeMins: row.prep_time_mins,
    isActive: Boolean(row.is_active),
    colorAccent: row.color_accent,
    itemCount: Number(row.item_count ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const brandSchema = z.object({
  name: z.string().trim().min(1, 'Brand name is required.').max(80),
  cuisine: z.string().trim().min(1).max(60).optional().default('Multi-Cuisine'),
  prepTimeMins: z.coerce.number().int().min(5).max(120).optional().default(20),
  colorAccent: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/).optional().default('#0F766E'),
  isActive: z.boolean().optional().default(true),
});

router.get('/', (req: AuthedRequest, res) => {
  const rows = queryAll<BrandRow>(
    `SELECT b.*,
       (SELECT COUNT(*) FROM menu_items m WHERE m.brand_id = b.id AND m.user_id = b.user_id) AS item_count
     FROM brands b
     WHERE b.user_id = ?
     ORDER BY b.created_at ASC`,
    [req.user!.id]
  );
  res.json({ brands: rows.map(mapBrand), quota: getUserQuotaUsage(req.user!.id) });
});

router.post('/', (req: AuthedRequest, res) => {
  const parsed = brandSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid brand details.' });
    return;
  }

  const quota = checkBrandQuota(req.user!.id, 1);
  if (!quota.allowed) {
    res.status(403).json({
      error: quota.message || 'Plan brand limit reached.',
      code: 'PLAN_LIMIT_REACHED',
      quota,
    });
    return;
  }

  const id = crypto.randomUUID();
  const slug = `${slugifyBrand(parsed.data.name)}-${id.slice(0, 6)}`;
  const now = new Date().toISOString();
  execute(
    `INSERT INTO brands (id, user_id, name, slug, cuisine, prep_time_mins, is_active, color_accent, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      req.user!.id,
      parsed.data.name,
      slug,
      parsed.data.cuisine,
      parsed.data.prepTimeMins,
      parsed.data.isActive ? 1 : 0,
      parsed.data.colorAccent,
      now,
      now,
    ]
  );

  const row = queryOne<BrandRow>(
    `SELECT b.*, 0 AS item_count FROM brands b WHERE b.id = ? AND b.user_id = ?`,
    [id, req.user!.id]
  )!;
  res.status(201).json({ brand: mapBrand(row) });
});

router.patch('/:id', (req: AuthedRequest, res) => {
  const existing = queryOne<BrandRow>(
    `SELECT * FROM brands WHERE id = ? AND user_id = ?`,
    [req.params.id, req.user!.id]
  );
  if (!existing) {
    res.status(404).json({ error: 'Kitchen brand not found.' });
    return;
  }

  const parsed = brandSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid brand update.' });
    return;
  }

  const now = new Date().toISOString();
  execute(
    `UPDATE brands
     SET name = ?, cuisine = ?, prep_time_mins = ?, color_accent = ?, is_active = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
    [
      parsed.data.name ?? existing.name,
      parsed.data.cuisine ?? existing.cuisine,
      parsed.data.prepTimeMins ?? existing.prep_time_mins,
      parsed.data.colorAccent ?? existing.color_accent,
      parsed.data.isActive !== undefined ? (parsed.data.isActive ? 1 : 0) : existing.is_active,
      now,
      existing.id,
      req.user!.id,
    ]
  );

  const updated = queryOne<BrandRow>(
    `SELECT b.*,
       (SELECT COUNT(*) FROM menu_items m WHERE m.brand_id = b.id AND m.user_id = b.user_id) AS item_count
     FROM brands b WHERE b.id = ? AND b.user_id = ?`,
    [existing.id, req.user!.id]
  )!;
  res.json({ brand: mapBrand(updated) });
});

router.delete('/:id', (req: AuthedRequest, res) => {
  const countRow = queryOne<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM brands WHERE user_id = ?`,
    [req.user!.id]
  );
  if ((countRow?.cnt ?? 0) <= 1) {
    res.status(400).json({ error: 'Keep at least one active kitchen brand on your account.' });
    return;
  }

  const existing = queryOne<BrandRow>(
    `SELECT * FROM brands WHERE id = ? AND user_id = ?`,
    [req.params.id, req.user!.id]
  );
  if (!existing) {
    res.status(404).json({ error: 'Kitchen brand not found.' });
    return;
  }

  execute(`DELETE FROM brands WHERE id = ? AND user_id = ?`, [existing.id, req.user!.id]);
  res.json({ deletedId: existing.id });
});

export default router;
