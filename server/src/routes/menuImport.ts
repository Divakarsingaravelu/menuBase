import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requireAuth, type AuthedRequest } from '../auth.js';
import { checkItemQuota } from '../billing.js';
import { execute, persistDatabase, queryOne } from '../db.js';
import {
  analyzeMenuCardBuffer,
  getDocumentIntelligenceConfig,
} from '../documentIntelligence.js';
import { env } from '../env.js';
import { inspectUploadBuffer } from '../menuParser.js';
import { buildDefaultPlatforms, dispatchItemSync } from '../syncEngine.js';

const router = Router();
router.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // Hard inline ceiling; F0 4 MB limit checked by preflight
    files: 1,
  },
});

function handleSingleUpload(req: Request, res: Response, next: NextFunction): void {
  upload.single('file')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({ error: 'Uploaded file exceeds the 10 MB inline upload limit.' });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }
    if (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Upload failed.' });
      return;
    }
    next();
  });
}

router.get('/status', (_req: AuthedRequest, res) => {
  res.json(getDocumentIntelligenceConfig());
});

router.post('/analyze', handleSingleUpload, async (req: AuthedRequest, res) => {
  try {
    const file = req.file;
    const rawTextParsed = z
      .string()
      .max(30_000, 'rawText exceeds the 30,000-character limit.')
      .optional()
      .safeParse(req.body?.rawText);

    if (!rawTextParsed.success) {
      res.status(400).json({ error: rawTextParsed.error.issues[0]?.message || 'Invalid rawText input.' });
      return;
    }
    const rawText = rawTextParsed.data;

    if (!file && (!rawText || !rawText.trim())) {
      res.status(400).json({
        error: 'Upload a PDF or photo menu card (multipart field "file") or provide rawText.',
      });
      return;
    }

    let preflight = null;
    if (file) {
      preflight = inspectUploadBuffer(
        file.buffer,
        file.mimetype || '',
        file.originalname || 'menu',
        env.AZURE_DOCUMENT_INTELLIGENCE_TIER
      );

      if (!preflight.ok) {
        res.status(400).json({
          error: preflight.error || 'Menu card file failed input preflight validation.',
          preflight,
        });
        return;
      }
    }

    const result = await analyzeMenuCardBuffer({
      buffer: file?.buffer,
      detectedFormat: preflight?.detectedFormat,
      rawText,
    });

    // Clean, minimal JSON payload ready for delivery-app sync
    const syncPayload = result.extraction.valid_items.map((item) => ({
      item_name: item.item_name,
      price: item.price,
      category: item.category,
      dietary_tag: item.dietary_tag,
      stock_status: item.stock_status,
    }));

    res.json({
      mode: result.mode,
      auth_mode: result.auth_mode,
      model_id: result.model_id,
      api_version: result.api_version,
      request_id: result.request_id,
      preflight,
      warnings: result.warnings,
      items: result.extraction.items,
      valid_items: result.extraction.valid_items,
      invalid_items: result.extraction.invalid_items,
      summary: result.extraction.summary,
      sync_payload: syncPayload,
    });
  } catch (err) {
    const status =
      typeof (err as { statusCode?: number }).statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : 502;
    const requestId = (err as { requestId?: string | null }).requestId ?? null;
    console.error('Document Intelligence analyze error:', { requestId, err });
    res.status(status >= 400 && status < 600 ? status : 502).json({
      error:
        env.NODE_ENV === 'production'
          ? 'Document analysis failed. Please retry.'
          : err instanceof Error
            ? err.message
            : 'Failed to analyze menu card with Azure AI Document Intelligence.',
      request_id: requestId,
    });
  }
});

const commitItemSchema = z.object({
  item_name: z.string().trim().min(1, 'item_name is required.').max(120),
  price: z.coerce.number().gt(0, 'price must be greater than 0.').max(100000),
  category: z.string().trim().min(1).max(50).default('Mains'),
  dietary_tag: z.enum(['veg', 'non_veg', 'vegan', 'egg', 'unknown']).default('unknown'),
  stock_status: z.enum(['in_stock', 'out_of_stock']).default('in_stock'),
});

router.post('/commit', (req: AuthedRequest, res) => {
  const schema = z.object({
    brandId: z.string().trim().optional(),
    items: z.array(commitItemSchema).min(1, 'Provide at least one validated item to sync.').max(200),
  });

  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid menu sync payload.' });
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

  let brandId = parsed.data.brandId
    ? queryOne<{ id: string }>(`SELECT id FROM brands WHERE id = ? AND user_id = ?`, [
        parsed.data.brandId,
        req.user!.id,
      ])?.id
    : queryOne<{ id: string }>(
        `SELECT id FROM brands WHERE user_id = ? ORDER BY created_at ASC LIMIT 1`,
        [req.user!.id]
      )?.id;

  if (!brandId) {
    res.status(404).json({ error: 'Selected kitchen brand not found.' });
    return;
  }

  const now = new Date().toISOString();
  const emojiForDiet = (tag: string, category: string) => {
    const c = category.toLowerCase();
    if (c.includes('drink')) return '🥤';
    if (c.includes('dessert')) return '🍰';
    if (c.includes('burger')) return '🍔';
    if (c.includes('side')) return '🍟';
    if (c.includes('starter')) return '🥢';
    if (tag === 'vegan') return '🥗';
    if (tag === 'veg') return '🍛';
    if (tag === 'non_veg') return '🍗';
    return '🍽️';
  };

  for (const item of parsed.data.items) {
    const id = crypto.randomUUID();
    const inStock = item.stock_status === 'in_stock';
    const description =
      item.dietary_tag !== 'unknown'
        ? `Dietary: ${item.dietary_tag.replace('_', '-')}. Imported via Document Intelligence.`
        : 'Imported via Document Intelligence.';
    const platforms = buildDefaultPlatforms(now, 'pending');

    execute(
      `INSERT INTO menu_items
        (id, user_id, brand_id, name, description, price, category, image, in_stock, platforms_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        req.user!.id,
        brandId,
        item.item_name,
        description,
        item.price,
        item.category,
        emojiForDiet(item.dietary_tag, item.category),
        inStock ? 1 : 0,
        JSON.stringify(platforms),
        now,
        now,
      ],
      true
    );

    dispatchItemSync({
      userId: req.user!.id,
      brandId,
      menuItemId: id,
      itemName: item.item_name,
      inStock,
      price: item.price,
      triggerSource: 'csv_import',
      deterministic: true,
      skipPersist: true,
    });
  }

  persistDatabase();

  res.status(201).json({
    importedCount: parsed.data.items.length,
    brandId,
  });
});

export default router;
