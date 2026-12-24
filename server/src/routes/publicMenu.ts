import { Router } from 'express';
import { queryAll, queryOne } from '../db.js';

const router = Router();

interface PublicBrandRow {
  id: string;
  user_id: string;
  name: string;
  slug: string;
  cuisine: string;
  prep_time_mins: number;
  color_accent: string;
  kitchen_name: string;
  currency: string;
}

interface PublicItemRow {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image: string;
  image_url: string | null;
  in_stock: number;
  modifiers_json: string;
}

interface ScheduleRow {
  category: string;
  start_time: string;
  end_time: string;
  enabled: number;
}

function isWithinTimeWindow(nowHhMm: string, start: string, end: string): boolean {
  if (start <= end) {
    return nowHhMm >= start && nowHhMm <= end;
  }
  // Overnight window (e.g., 22:00 - 03:00)
  return nowHhMm >= start || nowHhMm <= end;
}

// Public read-only menu endpoint for QR table ordering & digital menus (exposes no private user/billing fields).
router.get('/menus/:slug', (req, res) => {
  const slug = String(req.params.slug || '').trim().toLowerCase();
  if (!slug || !/^[a-z0-9-]+$/.test(slug)) {
    res.status(404).json({ error: 'Menu not found.' });
    return;
  }

  const brand = queryOne<PublicBrandRow>(
    `SELECT b.id, b.user_id, b.name, b.slug, b.cuisine, b.prep_time_mins, b.color_accent,
            u.kitchen_name, u.currency
     FROM brands b
     JOIN users u ON u.id = b.user_id
     WHERE b.slug = ? AND b.is_active = 1`,
    [slug]
  );

  if (!brand) {
    res.status(404).json({ error: 'Digital menu not found.' });
    return;
  }

  const schedules = queryAll<ScheduleRow>(
    `SELECT category, start_time, end_time, enabled
     FROM category_schedules
     WHERE user_id = ? AND (brand_id IS NULL OR brand_id = ?) AND enabled = 1`,
    [brand.user_id, brand.id]
  );

  const scheduleMap = new Map<string, ScheduleRow>();
  for (const s of schedules) {
    scheduleMap.set(s.category.toLowerCase(), s);
  }

  const now = new Date();
  const nowHhMm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  const items = queryAll<PublicItemRow>(
    `SELECT id, name, description, price, category, image, image_url, in_stock, modifiers_json
     FROM menu_items
     WHERE brand_id = ? AND user_id = ?
     ORDER BY category ASC, name ASC`,
    [brand.id, brand.user_id]
  ).map((row) => {
    const sched = scheduleMap.get(row.category.toLowerCase());
    const inWindow = sched ? isWithinTimeWindow(nowHhMm, sched.start_time, sched.end_time) : true;
    let modifiers: Array<{ name: string; priceDelta: number }> = [];
    try {
      const parsed = JSON.parse(row.modifiers_json || '[]');
      if (Array.isArray(parsed)) modifiers = parsed;
    } catch {
      modifiers = [];
    }

    return {
      id: row.id,
      name: row.name,
      description: row.description,
      price: Number(row.price),
      category: row.category,
      image: row.image,
      imageUrl: row.image_url ?? null,
      available: Boolean(row.in_stock) && inWindow,
      inStock: Boolean(row.in_stock),
      daypartWindow: sched ? `${sched.start_time}–${sched.end_time}` : null,
      modifiers,
    };
  });

  res.json({
    brand: {
      name: brand.name,
      slug: brand.slug,
      cuisine: brand.cuisine,
      prepTimeMins: brand.prep_time_mins,
      colorAccent: brand.color_accent,
      kitchenName: brand.kitchen_name,
      currency: brand.currency,
    },
    items,
  });
});

export default router;
