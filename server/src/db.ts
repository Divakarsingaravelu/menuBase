import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import { env } from './env.js';

export type PlatformKey = 'swiggy' | 'zomato' | 'uber_eats' | 'doordash';
export type SyncStatus = 'synced' | 'pending' | 'failed';

export interface PlatformState {
  status: SyncStatus;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export type PlatformsMap = Record<PlatformKey, PlatformState>;

export const PLATFORM_KEYS: PlatformKey[] = ['swiggy', 'zomato', 'uber_eats', 'doordash'];

export const PLATFORM_LABELS: Record<PlatformKey, string> = {
  swiggy: 'Swiggy',
  zomato: 'Zomato',
  uber_eats: 'Uber Eats',
  doordash: 'DoorDash',
};

let dbInstance: Database | null = null;
let currentDbPath: string = env.DB_PATH;
let inMemoryMode = false;

const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  owner_name TEXT NOT NULL DEFAULT '',
  kitchen_name TEXT NOT NULL DEFAULT 'My Kitchen',
  currency TEXT NOT NULL DEFAULT '₹',
  plan_tier TEXT NOT NULL DEFAULT 'growth',
  auto_sync INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS brands (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  cuisine TEXT NOT NULL DEFAULT 'Multi-Cuisine',
  prep_time_mins INTEGER NOT NULL DEFAULT 22,
  is_active INTEGER NOT NULL DEFAULT 1,
  color_accent TEXT NOT NULL DEFAULT '#0F766E',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS menu_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  brand_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price REAL NOT NULL DEFAULT 0,
  category TEXT NOT NULL DEFAULT 'Mains',
  image TEXT NOT NULL DEFAULT '🍽️',
  in_stock INTEGER NOT NULL DEFAULT 1,
  platforms_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (brand_id) REFERENCES brands(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sync_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  brand_id TEXT,
  menu_item_id TEXT,
  item_name TEXT NOT NULL,
  platform TEXT NOT NULL,
  status TEXT NOT NULL,
  trigger_source TEXT NOT NULL,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE NOT NULL,
  plan_tier TEXT NOT NULL DEFAULT 'starter',
  billing_cycle TEXT NOT NULL DEFAULT 'monthly',
  status TEXT NOT NULL DEFAULT 'active',
  provider TEXT NOT NULL DEFAULT 'test',
  razorpay_subscription_id TEXT,
  razorpay_order_id TEXT,
  razorpay_payment_id TEXT,
  amount_paise INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR',
  current_period_start TEXT,
  current_period_end TEXT,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS payment_records (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  subscription_id TEXT,
  provider TEXT NOT NULL,
  plan_tier TEXT NOT NULL,
  billing_cycle TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL,
  razorpay_order_id TEXT,
  razorpay_subscription_id TEXT,
  razorpay_payment_id TEXT,
  razorpay_signature TEXT,
  method TEXT,
  invoice_number TEXT,
  failure_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS webhook_events (
  id TEXT PRIMARY KEY,
  event_id TEXT UNIQUE NOT NULL,
  event_type TEXT NOT NULL,
  provider TEXT NOT NULL,
  user_id TEXT,
  signature_valid INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL DEFAULT '{}',
  processed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS enterprise_inquiries (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  brands_count INTEGER NOT NULL DEFAULT 10,
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'received',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS team_members (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  member_email TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'staff',
  status TEXT NOT NULL DEFAULT 'invited',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS category_schedules (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  brand_id TEXT,
  category TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_password_resets_hash ON password_resets(token_hash);
CREATE INDEX IF NOT EXISTS idx_team_members_owner ON team_members(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_category_schedules_user ON category_schedules(user_id);

CREATE INDEX IF NOT EXISTS idx_brands_user_id ON brands(user_id);
CREATE INDEX IF NOT EXISTS idx_menu_items_user_id ON menu_items(user_id);
CREATE INDEX IF NOT EXISTS idx_menu_items_brand_id ON menu_items(brand_id);
CREATE INDEX IF NOT EXISTS idx_sync_logs_user_created ON sync_logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_logs_platform ON sync_logs(user_id, platform);
CREATE INDEX IF NOT EXISTS idx_payment_records_user ON payment_records(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_records_order ON payment_records(razorpay_order_id);
CREATE INDEX IF NOT EXISTS idx_payment_records_sub ON payment_records(razorpay_subscription_id);
CREATE INDEX IF NOT EXISTS idx_webhook_events_event_id ON webhook_events(event_id);
`;

export async function initDatabase(options?: { dbPath?: string; inMemory?: boolean }): Promise<Database> {
  if (dbInstance && !options) {
    return dbInstance;
  }

  inMemoryMode = Boolean(options?.inMemory);
  currentDbPath = options?.dbPath ?? env.DB_PATH;

  const SQL = await initSqlJs();

  if (inMemoryMode) {
    dbInstance = new SQL.Database();
  } else {
    fs.mkdirSync(path.dirname(currentDbPath), { recursive: true });
    if (fs.existsSync(currentDbPath)) {
      const fileBuffer = fs.readFileSync(currentDbPath);
      dbInstance = new SQL.Database(fileBuffer);
    } else {
      dbInstance = new SQL.Database();
    }
  }

  dbInstance.run(SCHEMA_SQL);
  runMigrations(dbInstance);
  persistDatabase();
  return dbInstance;
}

function runMigrations(db: Database): void {
  const stmt = db.prepare(`PRAGMA table_info(menu_items)`);
  const existingCols = new Set<string>();
  while (stmt.step()) {
    const row = stmt.getAsObject() as { name?: string };
    if (typeof row.name === 'string') existingCols.add(row.name);
  }
  stmt.free();

  if (!existingCols.has('channel_prices_json')) {
    db.run(`ALTER TABLE menu_items ADD COLUMN channel_prices_json TEXT NOT NULL DEFAULT '{}'`);
  }
  if (!existingCols.has('modifiers_json')) {
    db.run(`ALTER TABLE menu_items ADD COLUMN modifiers_json TEXT NOT NULL DEFAULT '[]'`);
  }
  if (!existingCols.has('restock_at')) {
    db.run(`ALTER TABLE menu_items ADD COLUMN restock_at TEXT`);
  }

  const userStmt = db.prepare(`PRAGMA table_info(users)`);
  const userCols = new Set<string>();
  while (userStmt.step()) {
    const row = userStmt.getAsObject() as { name?: string };
    if (typeof row.name === 'string') userCols.add(row.name);
  }
  userStmt.free();
  if (!userCols.has('token_version')) {
    db.run(`ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userCols.has('role')) {
    db.run(`ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'owner'`);
  }

  if (!existingCols.has('image_url')) {
    db.run(`ALTER TABLE menu_items ADD COLUMN image_url TEXT`);
  }

  const brandStmt = db.prepare(`PRAGMA table_info(brands)`);
  const brandCols = new Set<string>();
  while (brandStmt.step()) {
    const row = brandStmt.getAsObject() as { name?: string };
    if (typeof row.name === 'string') brandCols.add(row.name);
  }
  brandStmt.free();
  if (!brandCols.has('slug')) {
    db.run(`ALTER TABLE brands ADD COLUMN slug TEXT`);
  }

  // Backfill slugs for any existing brands missing one
  const missingSlugs = db.prepare(`SELECT id, name FROM brands WHERE slug IS NULL OR slug = ''`);
  const toUpdate: Array<{ id: string; name: string }> = [];
  while (missingSlugs.step()) {
    const row = missingSlugs.getAsObject() as { id: string; name: string };
    toUpdate.push({ id: row.id, name: row.name });
  }
  missingSlugs.free();
  for (const b of toUpdate) {
    const base = slugifyBrand(b.name);
    const slug = `${base}-${b.id.slice(0, 6)}`;
    db.run(`UPDATE brands SET slug = ? WHERE id = ?`, [slug, b.id]);
  }
}

export function slugifyBrand(name: string): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return clean || 'kitchen';
}

export function getDb(): Database {
  if (!dbInstance) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return dbInstance;
}

export function persistDatabase(): void {
  if (!dbInstance || inMemoryMode) return;
  const data = dbInstance.export();
  const buffer = Buffer.from(data);
  fs.mkdirSync(path.dirname(currentDbPath), { recursive: true });
  const tmpPath = `${currentDbPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmpPath, buffer);
  fs.renameSync(tmpPath, currentDbPath);
}

export function closeDatabase(): void {
  if (dbInstance) {
    persistDatabase();
    dbInstance.close();
    dbInstance = null;
  }
}

export function queryAll<T = Record<string, SqlValue>>(sql: string, params: SqlValue[] = []): T[] {
  const db = getDb();
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows: T[] = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject() as unknown as T);
  }
  stmt.free();
  return rows;
}

export function queryOne<T = Record<string, SqlValue>>(sql: string, params: SqlValue[] = []): T | null {
  const rows = queryAll<T>(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

export function execute(sql: string, params: SqlValue[] = [], skipPersist = false): void {
  const db = getDb();
  db.run(sql, params);
  if (!skipPersist) {
    persistDatabase();
  }
}
