import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(ROOT_DIR, '.env') });

export const DEFAULT_DEV_JWT_SECRET = 'menubase-dev-secret-change-in-production-9f8e7d6c5b';

export const env = {
  PORT: Number(process.env.PORT || 4000),
  JWT_SECRET: process.env.JWT_SECRET || DEFAULT_DEV_JWT_SECRET,
  DB_PATH: process.env.DB_PATH || path.join(ROOT_DIR, 'server', 'data', 'menubase.sqlite'),
  NODE_ENV: process.env.NODE_ENV || 'development',
  CLIENT_DIST: path.join(ROOT_DIR, 'client', 'dist'),
  ALLOWED_ORIGINS: (process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://localhost:4000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  ALLOW_TEST_BILLING: process.env.ALLOW_TEST_BILLING === 'true',
  SEED_DEMO_DATA: process.env.SEED_DEMO_DATA === 'true',
  RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID || '',
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET || '',
  RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET || '',
  RAZORPAY_PLAN_GROWTH_MONTHLY: process.env.RAZORPAY_PLAN_GROWTH_MONTHLY || '',
  RAZORPAY_PLAN_GROWTH_ANNUAL: process.env.RAZORPAY_PLAN_GROWTH_ANNUAL || '',
  AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT: process.env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT || '',
  AZURE_DOCUMENT_INTELLIGENCE_KEY: process.env.AZURE_DOCUMENT_INTELLIGENCE_KEY || '',
  AZURE_DOCUMENT_INTELLIGENCE_TIER:
    (process.env.AZURE_DOCUMENT_INTELLIGENCE_TIER === 'F0' ? 'F0' : 'S0') as 'F0' | 'S0',
  AZURE_CLIENT_ID: process.env.AZURE_CLIENT_ID || '',
  AZURE_OPENAI_ENDPOINT: process.env.AZURE_OPENAI_ENDPOINT || '',
  AZURE_OPENAI_KEY: process.env.AZURE_OPENAI_KEY || '',
  AZURE_OPENAI_DEPLOYMENT: process.env.AZURE_OPENAI_DEPLOYMENT || '',
  AZURE_TRANSLATOR_ENDPOINT: process.env.AZURE_TRANSLATOR_ENDPOINT || '',
  AZURE_TRANSLATOR_KEY: process.env.AZURE_TRANSLATOR_KEY || '',
  AZURE_TRANSLATOR_REGION: process.env.AZURE_TRANSLATOR_REGION || '',
};

export function validateProductionEnv(): void {
  if (env.NODE_ENV !== 'production') return;
  if (!env.JWT_SECRET || env.JWT_SECRET === DEFAULT_DEV_JWT_SECRET || env.JWT_SECRET.length < 32) {
    throw new Error(
      'Unsafe JWT_SECRET in production. Set a random JWT_SECRET of at least 32 characters in .env.'
    );
  }
  if (
    !env.ALLOW_TEST_BILLING &&
    (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET || !env.RAZORPAY_WEBHOOK_SECRET)
  ) {
    throw new Error(
      'RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET are required in production (or set ALLOW_TEST_BILLING=true explicitly).'
    );
  }
}
