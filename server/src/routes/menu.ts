import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requireAuth, type AuthedRequest } from '../auth.js';
import { checkItemQuota } from '../billing.js';
import { execute, persistDatabase, queryAll, queryOne, slugifyBrand, type PlatformKey } from '../db.js';
import { enhanceAndTranslateDescription } from '../enhancer.js';
import { ROOT_DIR } from '../env.js';
import { buildDefaultPlatforms, dispatchItemSync, parsePlatforms } from '../syncEngine.js';

export const UPLOADS_DIR = path.join(ROOT_DIR, 'server', 'data', 'uploads');

const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024, files: 1 },
});

const router = Router();
router.use(requireAuth);

export interface MenuModifier {
  name: string;
  priceDelta: number;
}

export type ChannelPricesMap = Partial<Record<PlatformKey, number>>;

interface MenuItemRow {
  id: string;
  user_id: string;
  brand_id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image: string;
  image_url?: string | null;
  in_stock: number;
  platforms_json: string;
  channel_prices_json?: string;
  modifiers_json?: string;
  restock_at?: string | null;
  created_at: string;
  updated_at: string;
}

function parseChannelPrices(raw?: string): ChannelPricesMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: ChannelPricesMap = {};
    for (const key of ['swiggy', 'zomato', 'uber_eats', 'doordash'] as PlatformKey[]) {
      const value = parsed[key];
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        clean[key] = value;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function parseModifiers(raw?: string): MenuModifier[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is MenuModifier =>
          Boolean(m) &&
          typeof m.name === 'string' &&
          m.name.trim().length > 0 &&
          typeof m.priceDelta === 'number' &&
          Number.isFinite(m.priceDelta)
      )
      .map((m) => ({ name: m.name.trim().slice(0, 60), priceDelta: Math.round(m.priceDelta * 100) / 100 }));
  } catch {
    return [];
  }
}

function restoreExpiredStockPauses(userId: string): void {
  const nowIso = new Date().toISOString();
  const expired = queryAll<MenuItemRow>(
    `SELECT * FROM menu_items WHERE user_id = ? AND in_stock = 0 AND restock_at IS NOT NULL AND restock_at <= ?`,
    [userId, nowIso]
  );
  if (expired.length === 0) return;

  for (const row of expired) {
    execute(
      `UPDATE menu_items SET in_stock = 1, restock_at = NULL, updated_at = ? WHERE id = ? AND user_id = ?`,
      [nowIso, row.id, userId],
      true
    );
    dispatchItemSync({
      userId,
      brandId: row.brand_id,
      menuItemId: row.id,
      itemName: row.name,
      inStock: true,
      price: Number(row.price),
      triggerSource: 'stock_toggle',
      deterministic: true,
      skipPersist: true,
    });
  }
  persistDatabase();
}

function mapMenuItem(row: MenuItemRow) {
  return {
    id: row.id,
    userId: row.user_id,
    brandId: row.brand_id,
    name: row.name,
    description: row.description,
    price: Number(row.price),
    category: row.category,
    image: row.image,
    imageUrl: row.image_url ?? null,
    inStock: Boolean(row.in_stock),
    restockAt: row.restock_at ?? null,
    channelPrices: parseChannelPrices(row.channel_prices_json),
    modifiers: parseModifiers(row.modifiers_json),
    platforms: parsePlatforms(row.platforms_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const channelPricesSchema = z
  .object({
    swiggy: z.coerce.number().min(0).max(100000).optional(),
    zomato: z.coerce.number().min(0).max(100000).optional(),
    uber_eats: z.coerce.number().min(0).max(100000).optional(),
    doordash: z.coerce.number().min(0).max(100000).optional(),
  })
  .optional()
  .default({});

const modifiersSchema = z
  .array(
    z.object({
      name: z.string().trim().min(1).max(60),
      priceDelta: z.coerce.number().min(0).max(10000).default(0),
    })
  )
  .max(20)
  .optional()
  .default([]);

const menuItemSchema = z.object({
  brandId: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1, 'Item name is required.').max(120),
  description: z.string().trim().max(500).optional().default(''),
  price: z.coerce.number().min(0, 'Price must be zero or higher.').max(100000),
  category: z.string().trim().min(1, 'Category is required.').max(50),
  image: z.string().trim().min(1).max(16).optional().default('🍽️'),
  inStock: z.boolean().optional().default(true),
  restockAt: z.string().datetime().nullable().optional(),
  channelPrices: channelPricesSchema,
  modifiers: modifiersSchema,
});

function resolveBrandId(userId: string, requestedBrandId?: string): string | null {
  if (requestedBrandId) {
    const owned = queryOne<{ id: string }>(
      `SELECT id FROM brands WHERE id = ? AND user_id = ?`,
      [requestedBrandId, userId]
    );
    return owned ? owned.id : null;
  }

  const first = queryOne<{ id: string }>(
    `SELECT id FROM brands WHERE user_id = ? ORDER BY created_at ASC LIMIT 1`,
    [userId]
  );
  if (first) return first.id;

  const newId = crypto.randomUUID();
  const now = new Date().toISOString();
  execute(
    `INSERT INTO brands (id, user_id, name, slug, cuisine, prep_time_mins, is_active, color_accent, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [newId, userId, 'Main Kitchen', `${slugifyBrand('Main Kitchen')}-${newId.slice(0, 6)}`, 'House Kitchen', 20, 1, '#0F766E', now, now]
  );
  return newId;
}

function escapeCsvCell(value: string | number | boolean): string {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

router.get('/', (req: AuthedRequest, res) => {
  restoreExpiredStockPauses(req.user!.id);
  const brandId = typeof req.query.brandId === 'string' && req.query.brandId.trim() ? req.query.brandId.trim() : undefined;
  const rows = brandId
    ? queryAll<MenuItemRow>(
        `SELECT * FROM menu_items WHERE user_id = ? AND brand_id = ? ORDER BY updated_at DESC`,
        [req.user!.id, brandId]
      )
    : queryAll<MenuItemRow>(
        `SELECT * FROM menu_items WHERE user_id = ? ORDER BY updated_at DESC`,
        [req.user!.id]
      );

  res.json({ items: rows.map(mapMenuItem) });
});

router.get('/export-csv', (req: AuthedRequest, res) => {
  const brandId = typeof req.query.brandId === 'string' && req.query.brandId.trim() ? req.query.brandId.trim() : undefined;
  const rows = brandId
    ? queryAll<MenuItemRow>(
        `SELECT * FROM menu_items WHERE user_id = ? AND brand_id = ? ORDER BY category ASC, name ASC`,
        [req.user!.id, brandId]
      )
    : queryAll<MenuItemRow>(
        `SELECT * FROM menu_items WHERE user_id = ? ORDER BY category ASC, name ASC`,
        [req.user!.id]
      );

  const header = ['name', 'description', 'price', 'category', 'image', 'in_stock', 'swiggy_status', 'zomato_status', 'uber_eats_status', 'doordash_status'];
  const lines = [header.join(',')];

  for (const row of rows) {
    const platforms = parsePlatforms(row.platforms_json);
    lines.push(
      [
        escapeCsvCell(row.name),
        escapeCsvCell(row.description),
        escapeCsvCell(row.price),
        escapeCsvCell(row.category),
        escapeCsvCell(row.image),
        escapeCsvCell(Boolean(row.in_stock)),
        escapeCsvCell(platforms.swiggy.status),
        escapeCsvCell(platforms.zomato.status),
        escapeCsvCell(platforms.uber_eats.status),
        escapeCsvCell(platforms.doordash.status),
      ].join(',')
    );
  }

  const filename = brandId ? `menubase-brand-${brandId.slice(0, 8)}.csv` : 'menubase-menu-export.csv';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(lines.join('\n'));
});

router.post('/enhance-description', async (req: AuthedRequest, res) => {
  const schema = z.object({
    name: z.string().trim().min(1, 'Provide an item name to generate copy.').max(120),
    category: z.string().trim().max(50).optional().default('Mains'),
    currentDescription: z.string().trim().max(500).optional().default(''),
    tone: z.enum(['crisp', 'appetizing', 'chef_special']).optional().default('appetizing'),
    variant: z.coerce.number().int().min(0).max(500).optional().default(0),
    targetLanguage: z.enum(['en', 'hi', 'mr', 'ta', 'kn']).optional().default('en'),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid enhancement request.' });
    return;
  }

  const result = await enhanceAndTranslateDescription(parsed.data);
  res.json(result);
});

const importRowSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional().default(''),
  price: z.coerce.number().min(0).max(100000),
  category: z.string().trim().min(1).max(50).optional().default('Mains'),
  image: z.string().trim().min(1).max(16).optional().default('🍽️'),
  inStock: z.boolean().optional().default(true),
});

router.post('/import-csv', (req: AuthedRequest, res) => {
  const schema = z.object({
    brandId: z.string().trim().optional(),
    items: z.array(importRowSchema).min(1, 'No valid rows found to import.').max(200),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid import payload.' });
    return;
  }

  const quota = checkItemQuota(req.user!.id, parsed.data.items.length);
  if (!quota.allowed) {
    res.status(403).json({
      error: quota.message || 'Plan menu item limit reached.',
      code: 'PLAN_LIMIT_REACHED',
      quota,
    });
    return;
  }

  const brandId = resolveBrandId(req.user!.id, parsed.data.brandId);
  if (!brandId) {
    res.status(404).json({ error: 'Target kitchen brand not found.' });
    return;
  }

  const now = new Date().toISOString();
  const createdIds: string[] = [];

  for (const item of parsed.data.items) {
    const id = crypto.randomUUID();
    const initialPlatforms = buildDefaultPlatforms(now, 'pending');
    execute(
      `INSERT INTO menu_items
        (id, user_id, brand_id, name, description, price, category, image, in_stock, platforms_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        req.user!.id,
        brandId,
        item.name,
        item.description,
        item.price,
        item.category,
        item.image,
        item.inStock ? 1 : 0,
        JSON.stringify(initialPlatforms),
        now,
        now,
      ],
      true
    );

    dispatchItemSync({
      userId: req.user!.id,
      brandId,
      menuItemId: id,
      itemName: item.name,
      inStock: item.inStock,
      price: item.price,
      triggerSource: 'csv_import',
      deterministic: true,
      skipPersist: true,
    });

    createdIds.push(id);
  }

  persistDatabase();

  const createdRows = createdIds
    .map((id) =>
      queryOne<MenuItemRow>(`SELECT * FROM menu_items WHERE id = ? AND user_id = ?`, [
        id,
        req.user!.id,
      ])
    )
    .filter((r): r is MenuItemRow => Boolean(r));

  res.status(201).json({
    importedCount: createdRows.length,
    items: createdRows.map(mapMenuItem),
  });
});

router.post('/', (req: AuthedRequest, res) => {
  const parsed = menuItemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid menu item data.' });
    return;
  }

  const quota = checkItemQuota(req.user!.id, 1);
  if (!quota.allowed) {
    res.status(403).json({
      error: quota.message || 'Plan menu item limit reached.',
      code: 'PLAN_LIMIT_REACHED',
      quota,
    });
    return;
  }

  const brandId = resolveBrandId(req.user!.id, parsed.data.brandId);
  if (!brandId) {
    res.status(404).json({ error: 'Selected kitchen brand not found.' });
    return;
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const initialPlatforms = buildDefaultPlatforms(now, 'pending');

  execute(
    `INSERT INTO menu_items
      (id, user_id, brand_id, name, description, price, category, image, in_stock, platforms_json, channel_prices_json, modifiers_json, restock_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      req.user!.id,
      brandId,
      parsed.data.name,
      parsed.data.description,
      parsed.data.price,
      parsed.data.category,
      parsed.data.image,
      parsed.data.inStock ? 1 : 0,
      JSON.stringify(initialPlatforms),
      JSON.stringify(parsed.data.channelPrices ?? {}),
      JSON.stringify(parsed.data.modifiers ?? []),
      parsed.data.inStock ? null : (parsed.data.restockAt ?? null),
      now,
      now,
    ],
    true
  );

  if (req.user!.autoSync) {
    dispatchItemSync({
      userId: req.user!.id,
      brandId,
      menuItemId: id,
      itemName: parsed.data.name,
      inStock: parsed.data.inStock,
      price: parsed.data.price,
      triggerSource: 'item_created',
      deterministic: true,
    });
  } else {
    persistDatabase();
  }

  const row = queryOne<MenuItemRow>(`SELECT * FROM menu_items WHERE id = ? AND user_id = ?`, [
    id,
    req.user!.id,
  ])!;
  res.status(201).json({ item: mapMenuItem(row) });
});

router.patch('/:id', (req: AuthedRequest, res) => {
  const existing = queryOne<MenuItemRow>(
    `SELECT * FROM menu_items WHERE id = ? AND user_id = ?`,
    [req.params.id, req.user!.id]
  );
  if (!existing) {
    res.status(404).json({ error: 'Menu item not found.' });
    return;
  }

  const parsed = menuItemSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid menu item update.' });
    return;
  }

  let brandId = existing.brand_id;
  if (parsed.data.brandId) {
    const resolved = resolveBrandId(req.user!.id, parsed.data.brandId);
    if (!resolved) {
      res.status(404).json({ error: 'Target kitchen brand not found.' });
      return;
    }
    brandId = resolved;
  }

  const nextName = parsed.data.name ?? existing.name;
  const nextDescription = parsed.data.description ?? existing.description;
  const nextPrice = parsed.data.price ?? existing.price;
  const nextCategory = parsed.data.category ?? existing.category;
  const nextImage = parsed.data.image ?? existing.image;
  const nextInStock = parsed.data.inStock !== undefined ? parsed.data.inStock : Boolean(existing.in_stock);
  const nextChannelPrices =
    parsed.data.channelPrices !== undefined
      ? parsed.data.channelPrices
      : parseChannelPrices(existing.channel_prices_json);
  const nextModifiers =
    parsed.data.modifiers !== undefined
      ? parsed.data.modifiers
      : parseModifiers(existing.modifiers_json);
  const nextRestockAt = nextInStock
    ? null
    : parsed.data.restockAt !== undefined
      ? parsed.data.restockAt
      : (existing.restock_at ?? null);
  const now = new Date().toISOString();

  execute(
    `UPDATE menu_items
     SET brand_id = ?, name = ?, description = ?, price = ?, category = ?, image = ?, in_stock = ?, channel_prices_json = ?, modifiers_json = ?, restock_at = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
    [
      brandId,
      nextName,
      nextDescription,
      nextPrice,
      nextCategory,
      nextImage,
      nextInStock ? 1 : 0,
      JSON.stringify(nextChannelPrices),
      JSON.stringify(nextModifiers),
      nextRestockAt,
      now,
      existing.id,
      req.user!.id,
    ],
    true
  );

  if (req.user!.autoSync) {
    dispatchItemSync({
      userId: req.user!.id,
      brandId,
      menuItemId: existing.id,
      itemName: nextName,
      inStock: nextInStock,
      price: nextPrice,
      triggerSource: 'item_updated',
      deterministic: true,
    });
  } else {
    persistDatabase();
  }

  const updated = queryOne<MenuItemRow>(`SELECT * FROM menu_items WHERE id = ? AND user_id = ?`, [
    existing.id,
    req.user!.id,
  ])!;
  res.json({ item: mapMenuItem(updated) });
});

router.patch('/:id/stock', (req: AuthedRequest, res) => {
  const existing = queryOne<MenuItemRow>(
    `SELECT * FROM menu_items WHERE id = ? AND user_id = ?`,
    [req.params.id, req.user!.id]
  );
  if (!existing) {
    res.status(404).json({ error: 'Menu item not found.' });
    return;
  }

  const schema = z.object({
    inStock: z.boolean(),
    restockAt: z.string().datetime().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Boolean inStock value is required.' });
    return;
  }

  const now = new Date().toISOString();
  const nextRestockAt = parsed.data.inStock ? null : (parsed.data.restockAt ?? null);
  execute(
    `UPDATE menu_items SET in_stock = ?, restock_at = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
    [parsed.data.inStock ? 1 : 0, nextRestockAt, now, existing.id, req.user!.id],
    true
  );

  dispatchItemSync({
    userId: req.user!.id,
    brandId: existing.brand_id,
    menuItemId: existing.id,
    itemName: existing.name,
    inStock: parsed.data.inStock,
    price: Number(existing.price),
    triggerSource: 'stock_toggle',
    deterministic: true,
  });

  const updated = queryOne<MenuItemRow>(`SELECT * FROM menu_items WHERE id = ? AND user_id = ?`, [
    existing.id,
    req.user!.id,
  ])!;
  res.json({ item: mapMenuItem(updated) });
});

router.post('/bulk', (req: AuthedRequest, res) => {
  const schema = z.object({
    ids: z.array(z.string().trim().min(1)).min(1, 'Select at least one item.').max(200),
    action: z.enum(['in_stock', 'out_of_stock', 'price_adjust']),
    percent: z.coerce.number().min(-50).max(100).optional(),
  });

  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid bulk action.' });
    return;
  }

  const now = new Date().toISOString();
  let updatedCount = 0;

  for (const id of parsed.data.ids) {
    const row = queryOne<MenuItemRow>(
      `SELECT * FROM menu_items WHERE id = ? AND user_id = ?`,
      [id, req.user!.id]
    );
    if (!row) continue;

    let nextInStock = Boolean(row.in_stock);
    let nextPrice = Number(row.price);
    let trigger: 'stock_toggle' | 'item_updated' = 'item_updated';

    if (parsed.data.action === 'in_stock') {
      nextInStock = true;
      trigger = 'stock_toggle';
    } else if (parsed.data.action === 'out_of_stock') {
      nextInStock = false;
      trigger = 'stock_toggle';
    } else if (parsed.data.action === 'price_adjust') {
      const pct = parsed.data.percent ?? 0;
      nextPrice = Math.max(0, Math.round(Number(row.price) * (1 + pct / 100)));
      trigger = 'item_updated';
    }

    execute(
      `UPDATE menu_items SET in_stock = ?, price = ?, restock_at = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
      [
        nextInStock ? 1 : 0,
        nextPrice,
        nextInStock ? null : (row.restock_at ?? null),
        now,
        row.id,
        req.user!.id,
      ],
      true
    );

    dispatchItemSync({
      userId: req.user!.id,
      brandId: row.brand_id,
      menuItemId: row.id,
      itemName: row.name,
      inStock: nextInStock,
      price: nextPrice,
      triggerSource: trigger,
      deterministic: true,
      skipPersist: true,
    });

    updatedCount += 1;
  }

  persistDatabase();
  res.json({ updatedCount, action: parsed.data.action });
});

router.post('/:id/photo', photoUpload.single('photo'), (req: AuthedRequest, res) => {
  const existing = queryOne<MenuItemRow>(
    `SELECT * FROM menu_items WHERE id = ? AND user_id = ?`,
    [req.params.id, req.user!.id]
  );
  if (!existing) {
    res.status(404).json({ error: 'Menu item not found.' });
    return;
  }

  const file = req.file;
  if (!file || file.buffer.length === 0) {
    res.status(400).json({ error: 'Select a PNG, JPEG, or WebP dish photo.' });
    return;
  }

  const b = file.buffer;
  let ext = '';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    ext = 'png';
  } else if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    ext = 'jpg';
  } else if (
    b.length >= 12 &&
    b.subarray(0, 4).toString('ascii') === 'RIFF' &&
    b.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    ext = 'webp';
  }

  if (!ext) {
    res.status(400).json({ error: 'Only valid PNG, JPEG, or WebP images are allowed.' });
    return;
  }

  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  const filename = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, filename), b);

  const imageUrl = `/uploads/${filename}`;
  execute(
    `UPDATE menu_items SET image_url = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
    [imageUrl, new Date().toISOString(), existing.id, req.user!.id]
  );

  const updated = queryOne<MenuItemRow>(`SELECT * FROM menu_items WHERE id = ? AND user_id = ?`, [
    existing.id,
    req.user!.id,
  ])!;
  res.json({ item: mapMenuItem(updated), imageUrl });
});

router.delete('/:id', (req: AuthedRequest, res) => {
  const existing = queryOne<MenuItemRow>(
    `SELECT * FROM menu_items WHERE id = ? AND user_id = ?`,
    [req.params.id, req.user!.id]
  );
  if (!existing) {
    res.status(404).json({ error: 'Menu item not found.' });
    return;
  }

  execute(`DELETE FROM menu_items WHERE id = ? AND user_id = ?`, [existing.id, req.user!.id]);
  res.json({ deletedId: existing.id });
});

export default router;
