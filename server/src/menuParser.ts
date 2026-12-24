export type DietaryTag = 'veg' | 'non_veg' | 'vegan' | 'egg' | 'unknown';
export type StockStatus = 'in_stock' | 'out_of_stock';

export interface ValidationIssue {
  field: 'item_name' | 'price' | 'category' | 'file';
  message: string;
}

export interface ParsedMenuItem {
  row_index: number;
  item_name: string;
  price: number | null;
  category: string;
  dietary_tag: DietaryTag;
  stock_status: StockStatus;
  raw_text: string;
  confidence: number | null;
  source: 'table' | 'line' | 'text';
  valid: boolean;
  issues: ValidationIssue[];
}

export interface MenuExtractionResult {
  items: ParsedMenuItem[];
  valid_items: ParsedMenuItem[];
  invalid_items: ParsedMenuItem[];
  summary: {
    total_extracted: number;
    valid_count: number;
    invalid_count: number;
    categories: string[];
  };
}

export interface FilePreflightResult {
  ok: boolean;
  detectedFormat: string;
  sizeBytes: number;
  maxBytes: number;
  tier: 'F0' | 'S0';
  error?: string;
}

export function inspectUploadBuffer(
  buffer: Buffer,
  declaredMime: string,
  originalName: string,
  tier: 'F0' | 'S0' = 'S0'
): FilePreflightResult {
  const maxBytes = tier === 'F0' ? 4 * 1024 * 1024 : 10 * 1024 * 1024;
  const sizeBytes = buffer.length;

  if (sizeBytes === 0) {
    return {
      ok: false,
      detectedFormat: 'empty',
      sizeBytes,
      maxBytes,
      tier,
      error: 'Uploaded file is empty (0 bytes).',
    };
  }

  if (sizeBytes > maxBytes) {
    const limitMb = Math.round(maxBytes / (1024 * 1024));
    return {
      ok: false,
      detectedFormat: 'unknown',
      sizeBytes,
      maxBytes,
      tier,
      error: `File exceeds the ${limitMb} MB limit for Document Intelligence tier ${tier}.`,
    };
  }

  const headAscii = buffer.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
  const isPdf = buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isJpeg =
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff;
  const isBmp = buffer.length >= 2 && buffer[0] === 0x42 && buffer[1] === 0x4d;
  const isTiff =
    buffer.length >= 4 &&
    ((buffer[0] === 0x49 && buffer[1] === 0x49 && buffer[2] === 0x2a && buffer[3] === 0x00) ||
      (buffer[0] === 0x4d && buffer[1] === 0x4d && buffer[2] === 0x00 && buffer[3] === 0x2a));
  const isHeif =
    buffer.length >= 12 &&
    buffer.subarray(4, 8).toString('ascii') === 'ftyp' &&
    ['heic', 'heix', 'hevc', 'mif1', 'msf1'].includes(
      buffer.subarray(8, 12).toString('ascii').toLowerCase()
    );
  const isPlainText =
    declaredMime === 'text/plain' || originalName.toLowerCase().endsWith('.txt');
  const isHtml = headAscii.startsWith('<!doctype html') || headAscii.startsWith('<html');

  const ext = originalName.toLowerCase().split('.').pop() || '';
  if (isHtml && (ext === 'pdf' || declaredMime.includes('pdf'))) {
    return {
      ok: false,
      detectedFormat: 'html',
      sizeBytes,
      maxBytes,
      tier,
      error: 'Detected HTML content saved as PDF. Export a real PDF or image menu card.',
    };
  }

  let detectedFormat = 'unknown';
  if (isPdf) detectedFormat = 'pdf';
  else if (isPng) detectedFormat = 'png';
  else if (isJpeg) detectedFormat = 'jpeg';
  else if (isBmp) detectedFormat = 'bmp';
  else if (isTiff) detectedFormat = 'tiff';
  else if (isHeif) detectedFormat = 'heif';
  else if (isPlainText) detectedFormat = 'txt';

  if (detectedFormat === 'unknown') {
    return {
      ok: false,
      detectedFormat,
      sizeBytes,
      maxBytes,
      tier,
      error:
        'Unsupported file format. Upload a PDF, PNG, JPEG, BMP, TIFF, or HEIF menu card (matches Azure Document Intelligence v4.0 prebuilt-layout input requirements).',
    };
  }

  return { ok: true, detectedFormat, sizeBytes, maxBytes, tier };
}

const KNOWN_CATEGORY_PATTERNS: Array<{ pattern: RegExp; normalized: string }> = [
  { pattern: /^(starters?|appetizers?|small plates?|snacks?|chaat|tapas)\b/i, normalized: 'Starters' },
  { pattern: /^(soups?|salads?)\b/i, normalized: 'Starters' },
  { pattern: /^(bowls?|rice bowls?|meal bowls?)\b/i, normalized: 'Bowls' },
  { pattern: /^(burgers?|sliders?|sandwiches?|wraps?|rolls?|kathi)\b/i, normalized: 'Burgers' },
  { pattern: /^(mains?|main course|entrees?|curries?|gravy|biryanis?|thalis?|tandoor|kebabs?|noodles?|pasta|pizza|chef'?s? specials?)\b/i, normalized: 'Mains' },
  { pattern: /^(breads?|roti|naan|paratha|sides?|accompaniments?|fries|extras?|add[- ]?ons?)\b/i, normalized: 'Sides' },
  { pattern: /^(drinks?|beverages?|bevs?|mocktails?|coolers?|shakes?|smoothies?|coffee|tea|juices?)\b/i, normalized: 'Drinks' },
  { pattern: /^(desserts?|sweets?|mithai|cakes?|bakery|ice creams?|pastries?)\b/i, normalized: 'Desserts' },
];

export function detectCategoryHeading(line: string): string | null {
  const cleaned = line
    .replace(/^[#*\-_=•·\s]+/, '')
    .replace(/[:\-_=•·\s]+$/, '')
    .trim();
  if (!cleaned || cleaned.length > 42) return null;
  // A heading must not contain a clear price token
  if (/(?:₹|rs\.?|inr|\$|£|€)\s*\d/i.test(cleaned)) return null;
  if (/\s\d{2,5}(?:\.\d{1,2})?$/.test(cleaned)) return null;

  for (const { pattern, normalized } of KNOWN_CATEGORY_PATTERNS) {
    if (pattern.test(cleaned)) {
      return normalized;
    }
  }

  // All-caps short heading without digits (e.g. "WOOD FIRED PIZZAS")
  if (
    cleaned === cleaned.toUpperCase() &&
    /[A-Z]{3,}/.test(cleaned) &&
    !/\d/.test(cleaned) &&
    cleaned.split(/\s+/).length <= 4
  ) {
    return cleaned
      .toLowerCase()
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }

  return null;
}

export function detectDietaryTag(text: string): DietaryTag {
  const lower = text.toLowerCase();

  // Check explicit bracketed/labeled tags first
  if (/\bvegan\b|\(vg\)|\[vg\]|\bvg\b/i.test(lower)) return 'vegan';
  if (/\bnon[\s-]?veg(?:etarian)?\b|\(nv\)|\[nv\]|🔴/i.test(lower)) return 'non_veg';
  if (/\begg(?:itarian)?\b|\(e\)|\[e\]|🟡/i.test(lower)) return 'egg';
  if (/\bpure\s*veg\b|\bveg(?:etarian)?\b|\(v\)|\[v\]|🟢/i.test(lower)) return 'veg';

  // Ingredient hints (conservative)
  if (/\b(chicken|mutton|lamb|beef|pork|bacon|fish|prawn|shrimp|crab|seafood|salmon|tuna|keema|pepperoni|salami)\b/i.test(lower)) {
    return 'non_veg';
  }
  if (/\b(omelette|anda|eggs?)\b/i.test(lower)) {
    return 'egg';
  }
  if (/\b(paneer|tofu|dal|lentil|mushroom|jackfruit|chana|rajma|aloo|gobi|palak|soya|chaap|sabzi)\b/i.test(lower)) {
    return 'veg';
  }
  return 'unknown';
}

export function detectStockStatus(text: string): StockStatus {
  if (/\b(out\s*of\s*stock|sold\s*out|unavailable|86|86'd|oos|finished|not\s*available)\b/i.test(text)) {
    return 'out_of_stock';
  }
  return 'in_stock';
}

export function parsePriceToken(raw: string): number | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();

  // Reject clearly negative numbers
  if (/(?:^|\s)-\s*(?:₹|rs\.?|inr|\$|£|€)?\s*\d/i.test(trimmed)) {
    const negMatch = trimmed.match(/-\s*(?:₹|rs\.?|inr|\$|£|€)?\s*(\d[\d,]*(?:\.\d{1,2})?)/i);
    if (negMatch) {
      return -Number(negMatch[1].replace(/,/g, ''));
    }
  }

  // Prefer explicit currency-prefixed token
  const currencyMatch = trimmed.match(
    /(?:₹|rs\.?|inr|\$|£|€)\s*(\d[\d,]*(?:\.\d{1,2})?)/i
  );
  if (currencyMatch) {
    const value = Number(currencyMatch[1].replace(/,/g, ''));
    return Number.isFinite(value) ? value : null;
  }

  // Fallback: standalone numeric price cell or trailing price
  const numericMatch = trimmed.match(/^\s*(\d[\d,]*(?:\.\d{1,2})?)\s*\/?-?\s*$/);
  if (numericMatch) {
    const value = Number(numericMatch[1].replace(/,/g, ''));
    return Number.isFinite(value) ? value : null;
  }

  const trailingMatch = trimmed.match(/(?:^|[\s|•\-–—\.]{1,})(\d{1,5}(?:,\d{3})*(?:\.\d{1,2})?)\s*\/?-?\s*$/);
  if (trailingMatch) {
    const value = Number(trailingMatch[1].replace(/,/g, ''));
    return Number.isFinite(value) ? value : null;
  }

  return null;
}

export function cleanItemName(raw: string): string {
  return raw
    // Remove leading bullet/number markers
    .replace(/^[\s•·▪▫◦\-*]+/, '')
    .replace(/^\d{1,2}[.)]\s+/, '')
    // Remove explicit dietary / stock tags from name
    .replace(/🟢|🔴|🟡/g, '')
    .replace(/\((?:v|vg|nv|e|veg|non[\s-]?veg|vegan|egg|86|out\s*of\s*stock|sold\s*out|oos|unavailable)\)/gi, '')
    .replace(/\[(?:v|vg|nv|e|veg|non[\s-]?veg|vegan|egg|86|out\s*of\s*stock|sold\s*out|oos|unavailable)\]/gi, '')
    .replace(/\b(?:out\s*of\s*stock|sold\s*out|unavailable|86'd)\b/gi, '')
    // Remove trailing price tokens
    .replace(/(?:₹|rs\.?|inr|\$|£|€)\s*-?\d[\d,]*(?:\.\d{1,2})?\s*\/?-?$/i, '')
    .replace(/(?:[-–—.|•:\s]+)\s*-?\d{1,5}(?:,\d{3})*(?:\.\d{1,2})?\s*\/?-?\s*$/, '')
    // Collapse dot leaders & extra separators
    .replace(/\.{2,}/g, ' ')
    .replace(/[\-|–—•:,\s]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function buildValidatedItem(input: {
  rowIndex: number;
  rawName: string;
  rawPrice: string | number | null;
  rawContext?: string;
  category: string;
  dietaryTag?: DietaryTag;
  stockStatus?: StockStatus;
  confidence?: number | null;
  source: 'table' | 'line' | 'text';
  rawText: string;
}): ParsedMenuItem {
  const combined = `${input.rawName} ${input.rawContext ?? ''} ${input.rawText}`;
  const itemName = cleanItemName(input.rawName);
  const price =
    typeof input.rawPrice === 'number'
      ? input.rawPrice
      : typeof input.rawPrice === 'string'
        ? parsePriceToken(input.rawPrice)
        : null;

  const issues: ValidationIssue[] = [];
  if (!itemName || itemName.length < 2) {
    issues.push({ field: 'item_name', message: 'Missing or invalid item name.' });
  }
  if (price === null || !Number.isFinite(price)) {
    issues.push({ field: 'price', message: 'Missing or non-numeric price.' });
  } else if (price <= 0) {
    issues.push({ field: 'price', message: `Invalid price (${price}): must be greater than 0.` });
  } else if (price > 100000) {
    issues.push({ field: 'price', message: `Price (${price}) exceeds allowed limit (100,000).` });
  }

  return {
    row_index: input.rowIndex,
    item_name: itemName,
    price: price !== null && Number.isFinite(price) ? Math.round(price * 100) / 100 : null,
    category: input.category || 'Mains',
    dietary_tag: input.dietaryTag && input.dietaryTag !== 'unknown'
      ? input.dietaryTag
      : detectDietaryTag(combined),
    stock_status: input.stockStatus ?? detectStockStatus(combined),
    raw_text: input.rawText.trim(),
    confidence: input.confidence ?? null,
    source: input.source,
    valid: issues.length === 0,
    issues,
  };
}

export function finalizeExtraction(items: ParsedMenuItem[]): MenuExtractionResult {
  const validItems = items.filter((item) => item.valid);
  const invalidItems = items.filter((item) => !item.valid);
  const categories = Array.from(new Set(items.map((item) => item.category))).filter(Boolean);

  return {
    items,
    valid_items: validItems,
    invalid_items: invalidItems,
    summary: {
      total_extracted: items.length,
      valid_count: validItems.length,
      invalid_count: invalidItems.length,
      categories,
    },
  };
}

export interface AzureLayoutCell {
  rowIndex: number;
  columnIndex: number;
  content: string;
  kind?: string;
}

export interface AzureLayoutTable {
  rowCount: number;
  columnCount: number;
  cells: AzureLayoutCell[];
}

export interface AzureLayoutPageLine {
  content: string;
}

export interface AzureAnalyzeResultLike {
  content?: string;
  tables?: AzureLayoutTable[];
  pages?: Array<{ lines?: AzureLayoutPageLine[] }>;
}

/**
 * Cleans raw menu text lines (from PDF/OCR text or local fallback) into structured, validated items.
 */
export function parseRawMenuText(rawText: string, source: 'line' | 'text' = 'text'): MenuExtractionResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const items: ParsedMenuItem[] = [];
  let currentCategory = 'Mains';
  let rowIndex = 1;

  for (const line of lines) {
    // Skip pure divider rules or page numbers
    if (/^[\-_=*•·\s]+$/.test(line) || /^page\s+\d+(\s+of\s+\d+)?$/i.test(line)) {
      continue;
    }

    // Check if the line is a pipe/tab-delimited row (e.g., "Paneer Tikka | ₹299 | Starters | Veg | in_stock")
    if (/[|\t]/.test(line)) {
      const parts = line.split(/[|\t]/).map((p) => p.trim());
      if (parts.length >= 2) {
        const lowerHeader = parts[0].toLowerCase();
        if (['item', 'item_name', 'dish', 'name'].includes(lowerHeader)) {
          continue;
        }
        const maybeCat = parts[2] && !/(?:₹|rs\.?|\$|\d{2,})/i.test(parts[2]) ? parts[2] : currentCategory;
        const dietText = parts[3] || line;
        const stockText = parts[4] || line;
        items.push(
          buildValidatedItem({
            rowIndex: rowIndex++,
            rawName: parts[0],
            rawPrice: parts[1],
            rawContext: parts.slice(2).join(' '),
            category: maybeCat || currentCategory,
            dietaryTag: detectDietaryTag(dietText),
            stockStatus: detectStockStatus(stockText),
            source,
            rawText: line,
          })
        );
        continue;
      }
    }

    const heading = detectCategoryHeading(line);
    if (heading) {
      currentCategory = heading;
      continue;
    }

    // Skip obvious marketing header/footer lines with no price and no stock tag
    const price = parsePriceToken(line);
    const looksLikeMenuEntry =
      price !== null ||
      /\b(price|tbd|ask|n\/a|invalid|missing|out\s*of\s*stock|sold\s*out|86)\b/i.test(line) ||
      /(?:₹|rs\.?|inr|\$|£|€)/i.test(line);

    if (!looksLikeMenuEntry) {
      continue;
    }

    items.push(
      buildValidatedItem({
        rowIndex: rowIndex++,
        rawName: line,
        rawPrice: line,
        category: currentCategory,
        source,
        rawText: line,
      })
    );
  }

  return finalizeExtraction(items);
}

/**
 * Cleans an Azure AI Document Intelligence `prebuilt-layout` (`2024-11-30`) AnalyzeResult
 * into structured, validated delivery-app menu items.
 */
export function parseAzureLayoutResult(analyzeResult: AzureAnalyzeResultLike): MenuExtractionResult {
  const items: ParsedMenuItem[] = [];
  let rowIndex = 1;
  const seenKeys = new Set<string>();

  // 1. Prefer structured tables extracted by prebuilt-layout
  if (Array.isArray(analyzeResult.tables) && analyzeResult.tables.length > 0) {
    let currentCategory = 'Mains';

    for (const table of analyzeResult.tables) {
      const grid: string[][] = Array.from({ length: table.rowCount }, () =>
        Array.from({ length: table.columnCount }, () => '')
      );

      for (const cell of table.cells) {
        if (cell.rowIndex < table.rowCount && cell.columnIndex < table.columnCount) {
          grid[cell.rowIndex][cell.columnIndex] = (cell.content || '').trim();
        }
      }

      if (grid.length === 0) continue;

      // Detect column mapping from first row if it looks like a header
      let startRow = 0;
      let nameCol = 0;
      let priceCol = table.columnCount > 1 ? 1 : -1;
      let categoryCol = -1;
      let dietCol = -1;
      let stockCol = -1;

      const headerRow = grid[0].map((c) => c.toLowerCase());
      const hasHeader = headerRow.some((c) =>
        /(item|dish|name|price|rate|cost|amount|category|type|diet|veg|stock|status)/.test(c)
      );

      if (hasHeader) {
        startRow = 1;
        headerRow.forEach((h, idx) => {
          if (/(item|dish|name|menu)/.test(h)) nameCol = idx;
          else if (/(price|rate|cost|amount|inr|₹|\$)/.test(h)) priceCol = idx;
          else if (/(category|section|group)/.test(h)) categoryCol = idx;
          else if (/(diet|veg|tag|type)/.test(h)) dietCol = idx;
          else if (/(stock|status|avail)/.test(h)) stockCol = idx;
        });
      }

      for (let r = startRow; r < grid.length; r++) {
        const row = grid[r];
        const joined = row.filter(Boolean).join(' | ');
        if (!joined) continue;

        // Single non-empty cell may be a category subheader inside the table
        const nonEmpty = row.filter((c) => c.trim().length > 0);
        if (nonEmpty.length === 1) {
          const maybeCat = detectCategoryHeading(nonEmpty[0]);
          if (maybeCat) {
            currentCategory = maybeCat;
            continue;
          }
        }

        const rawName = row[nameCol] ?? '';
        const rawPrice = priceCol >= 0 ? row[priceCol] ?? '' : joined;
        const rowCat = categoryCol >= 0 && row[categoryCol] ? row[categoryCol] : currentCategory;
        const dietContext = dietCol >= 0 ? row[dietCol] ?? '' : joined;
        const stockContext = stockCol >= 0 ? row[stockCol] ?? '' : joined;

        const parsed = buildValidatedItem({
          rowIndex: rowIndex++,
          rawName,
          rawPrice,
          rawContext: joined,
          category: rowCat || currentCategory,
          dietaryTag: detectDietaryTag(dietContext),
          stockStatus: detectStockStatus(stockContext),
          source: 'table',
          rawText: joined,
        });

        items.push(parsed);
        if (parsed.item_name) {
          seenKeys.add(`${parsed.item_name.toLowerCase()}::${parsed.price ?? ''}`);
        }
      }
    }
  }

  // 2. Also scan page lines (or full content) to capture items outside tables
  const lineText =
    analyzeResult.pages && analyzeResult.pages.length > 0
      ? analyzeResult.pages
          .flatMap((p) => (p.lines ?? []).map((l) => l.content))
          .join('\n')
      : analyzeResult.content ?? '';

  if (lineText.trim()) {
    const lineParsed = parseRawMenuText(lineText, 'line');
    for (const candidate of lineParsed.items) {
      const key = `${candidate.item_name.toLowerCase()}::${candidate.price ?? ''}`;
      if (candidate.item_name && seenKeys.has(key)) {
        continue;
      }
      // If tables already captured cleanly, avoid duplicating raw table lines that lost columns
      if (items.length > 0 && candidate.source === 'line') {
        const nameLower = candidate.item_name.toLowerCase();
        const alreadyHaveName = items.some(
          (existing) =>
            existing.item_name &&
            existing.item_name.toLowerCase() === nameLower
        );
        if (alreadyHaveName) continue;
      }
      items.push({ ...candidate, row_index: rowIndex++ });
    }
  }

  return finalizeExtraction(items);
}

/**
 * Sample menu card text used strictly for local demo preview when Azure credentials are absent.
 */
export const SAMPLE_EXTRACTED_MENU_TEXT = `STARTERS
Crispy Corn Pepper Salt (V) ............ ₹219
Chicken 65 Bites (NV) .................. ₹279
Paneer Tikka Skewers [V] ............... ₹289
Missing Price Starter .................. TBD

MAINS
Smoked Dal Makhani Bowl (V) ............ ₹299
Butter Chicken Masala (NV) ............. ₹349
Tofu Thai Green Curry (Vegan) .......... ₹329
[Out of Stock] Mutton Rogan Josh (NV) .. ₹419
₹199

DRINKS
Kokum Chilli Sparkler (Vegan) .......... ₹129
Badam Cold Coffee (V) .................. -150

DESSERTS
Filter Coffee Tiramisu (Egg) ........... ₹249`;
