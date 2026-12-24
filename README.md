# MenuBase

Full-stack multi-brand menu management, delivery-channel sync, billing, OCR import, and guest QR menu platform for cloud kitchens, ghost kitchens, and independent restaurant operators.

> Default workspace preview brand: **Diva's Kitchen** (`demo@menubase.app` / `demo1234` in development).

---

## Features

### Menu Operations
- **Multi-brand catalog:** Manage multiple virtual brands from one account with per-brand accent colors, prep times, and server-side plan quotas (`Starter`: 1 brand / 50 items; `Growth`: 5 brands / unlimited items; `Enterprise`: unlimited).
- **Instant 86 & scheduled auto-restore:** Optimistic in-stock / out-of-stock toggles with optional restock timers (`1h`, `2h`, `4h`, `Tomorrow 9:00 AM`) that auto-restore expired pauses on fetch.
- **Channel-specific pricing & modifiers:** Per-platform price overrides (Swiggy, Zomato, Uber Eats, DoorDash) plus custom add-ons/modifiers (`name` + `priceDelta`).
- **Bulk actions & analytics:** Multi-select bulk bar (`Mark in stock`, `Mark 86`, `+10% price`, `-10% price`) and live KPI strip (**Total items**, **In stock**, **86 / Paused**, **Sync health %**).
- **Dish photo uploads:** Magic-byte validated PNG/JPEG/WebP uploads (3 MB max) served safely with `X-Content-Type-Options: nosniff` and `CSP: default-src 'none'`.
- **Dayparting schedules:** Category serving windows (`HH:MM–HH:MM`, including overnight windows like `22:00–03:00`) reflected automatically on public QR menus.
- **Public digital QR menus (`/menu/:slug`):** Unauthenticated mobile-friendly guest menu with search, category tabs, modifiers, dish photos, availability notes, and downloadable/scannable QR codes on each brand card.
- **CSV import/export & sync audit logs:** RFC-4180 CSV tools with formula-injection neutralization (`=`, `+`, `-`, `@`, `\t`, `\r`), persisted audit logs, webhook failure simulator, retries, and CSV log export.

### Billing (Razorpay)
- **Plans:** `Starter` (`₹0`), `Growth` (`₹2,499/mo` or `₹1,999/mo` billed annually at `₹23,988/yr`), `Enterprise` (custom inquiry).
- **Security:** Server-derived INR amounts, timing-safe HMAC-SHA256 verification on payment callbacks and raw-body webhooks (`POST /api/billing/webhook`), duplicate `event_id` idempotency, payment replay protection, and webhook amount/currency verification.
- **Test mode:** Automatically runs in a clearly labeled local test mode (UPI / Card / Netbanking) when Razorpay keys are unset in development; **disabled (`403`) in production** unless `ALLOW_TEST_BILLING=true`.
- **GST PDF invoices:** Pure-Node PDF 1.4 invoice downloads (`GET /api/billing/invoices/:paymentId/pdf`) with 18% GST breakdown (9% CGST + 9% SGST).

### AI Integrations (Azure)
- **Menu Card OCR (`prebuilt-layout`, v4.0 GA `2024-11-30`):** Upload PDF/PNG/JPEG/BMP/TIFF/HEIF menu cards via `POST /api/menu-import/analyze`. Uses `@azure-rest/ai-document-intelligence` with `getLongRunningPoller`, magic-byte preflight, tier size checks (`F0` 4 MB / `S0` 10 MB inline), structured extraction (`item_name`, `price`, `category`, `dietary_tag`, `stock_status`), inline editing/re-validation, and copyable `sync_payload` JSON.
- **Description enhancer & multi-language menus:** Optional Azure OpenAI rewrite + Azure AI Translator GA (`api-version=2026-06-06`) across English, Hindi, Marathi, Tamil, and Kannada, with a local fallback engine when keys are absent.
- **Keyless auth:** Uses `DefaultAzureCredential` in development and `ManagedIdentityCredential` (optional `AZURE_CLIENT_ID`) in production when API keys are omitted.

### Auth, Teams & Security
- **`HttpOnly` cookie sessions** (`menubase_session`, `SameSite=Lax`, `Secure` in production, 24h TTL) — **no JWTs in `localStorage`**.
- **Server-side revocation:** `users.token_version` incremented on `POST /api/auth/logout` and password reset.
- **Password reset:** SHA-256 hashed 1-hour reset tokens (`POST /api/auth/forgot-password` / `/reset-password`) with generic responses to prevent account enumeration.
- **Team roles (RBAC):** `owner`, `manager`, `staff` roles with `requireRole(...)` middleware and owner-scoped `/api/team` management.
- **Hardening:** `helmet` strict CSP (no `'unsafe-inline'` in `script-src`), explicit `ALLOWED_ORIGINS` CORS allowlist, scoped `express-rate-limit` limiters (auth, OCR, AI enhancer, billing/backup), `trust proxy` in production, owner-scoped JSON backup (`GET /api/auth/backup`), structured secret-redacting JSON logger (`server/src/logger.ts`), and **`0` npm audit vulnerabilities**.

---

## Tech Stack

- **Frontend:** React 18, Vite 6, TypeScript, React Router 7, Tailwind CSS, Zustand, Lucide icons, `qrcode`
- **Backend:** Node.js 22+, Express 4, TypeScript, Zod 4, `bcryptjs`, `jsonwebtoken`, `helmet`, `express-rate-limit`, `multer`, `@azure-rest/ai-document-intelligence`, `@azure/identity`
- **Database:** SQLite via `sql.js` (zero-config local persistence with idempotent migrations) + production PostgreSQL schema parity at [`server/postgres/schema.sql`](server/postgres/schema.sql)
- **Testing & CI:** Vitest 4 + Supertest integration suite, multi-stage non-root [`Dockerfile`](Dockerfile), GitHub Actions workflow template [`docs/ci.yml.example`](docs/ci.yml.example)

---

## Quick Start

```bash
npm install
cp .env.example .env
npm run dev
```

- **Frontend:** `http://localhost:5173`
- **Backend API:** `http://localhost:4000`
- **Health / Readiness:** `GET /api/health` · `GET /api/ready`
- **Dev demo login:** `demo@menubase.app` / `demo1234` *(seeded only when `NODE_ENV !== 'production'` or `SEED_DEMO_DATA=true`)*

---

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Runs Express API (`:4000`) and Vite dev server (`:5173`) concurrently |
| `npm run typecheck` | Strict TypeScript checks across client and server |
| `npm test` | Runs end-to-end API integration tests in-memory with Vitest |
| `npm run build` | Builds frontend (`client/dist`) and compiles server (`server/dist`) |
| `npm start` | Starts production server serving `/api`, `/uploads`, and static SPA |
| `npm run seed` | Initializes database and seeds demo data manually |
| `npm audit --audit-level=high` | Dependency vulnerability check |

---

## Environment Variables

See [`.env.example`](.env.example) for the complete template:

| Variable | Required in prod | Purpose |
| --- | --- | --- |
| `PORT` | No (`4000`) | HTTP listen port |
| `NODE_ENV` | Yes (`production`) | Enables strict validation, secure cookies, `trust proxy`, disables demo seed & test billing |
| `JWT_SECRET` | Yes (≥32 chars) | Secret signing key for session JWTs |
| `ALLOWED_ORIGINS` | Yes | Comma-separated CORS origin allowlist |
| `DB_PATH` | No | Path to SQLite file (`./server/data/menubase.sqlite`) |
| `ALLOW_TEST_BILLING` | No (`false`) | Explicitly permits Razorpay test mode when true |
| `SEED_DEMO_DATA` | No (`false`) | Explicitly seeds `demo@menubase.app` in production |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | Yes* | Live Razorpay API & webhook HMAC credentials |
| `RAZORPAY_PLAN_GROWTH_MONTHLY` / `RAZORPAY_PLAN_GROWTH_ANNUAL` | No | Optional recurring Razorpay Plan IDs (defaults to Orders API) |
| `AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT` / `KEY` / `TIER` | No | Azure AI Document Intelligence (`prebuilt-layout`, `F0`/`S0`) |
| `AZURE_CLIENT_ID` | No | Optional user-assigned managed identity client ID |
| `AZURE_OPENAI_ENDPOINT` / `KEY` / `DEPLOYMENT` | No | Optional Azure OpenAI menu description rewriter |
| `AZURE_TRANSLATOR_ENDPOINT` / `KEY` / `REGION` | No | Optional Azure AI Translator (`2026-06-06`) |

---

## API Overview

| Group | Endpoints |
| --- | --- |
| **Health** | `GET /api/health`, `GET /api/ready` |
| **Public QR Menu** | `GET /api/public/menus/:slug` |
| **Auth** | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `PATCH /api/auth/me`, `GET /api/auth/backup`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password` |
| **Brands** | `GET /api/brands`, `POST /api/brands`, `PATCH /api/brands/:id`, `DELETE /api/brands/:id` |
| **Menu Items** | `GET /api/menu-items`, `POST /api/menu-items`, `PATCH /api/menu-items/:id`, `PATCH /api/menu-items/:id/stock`, `POST /api/menu-items/bulk`, `POST /api/menu-items/:id/photo`, `DELETE /api/menu-items/:id`, `GET /api/menu-items/export-csv`, `POST /api/menu-items/import-csv`, `POST /api/menu-items/enhance-description` |
| **OCR Import** | `GET /api/menu-import/status`, `POST /api/menu-import/analyze`, `POST /api/menu-import/commit` |
| **Sync & Logs** | `GET /api/sync/summary`, `GET /api/sync/logs`, `POST /api/sync/retry`, `POST /api/sync/webhooks/simulate` |
| **Billing** | `GET /api/billing/status`, `POST /api/billing/checkout`, `POST /api/billing/verify`, `POST /api/billing/cancel`, `POST /api/billing/resume`, `GET /api/billing/invoices/:paymentId/pdf`, `POST /api/billing/enterprise-inquiry`, `POST /api/billing/webhook` |
| **Teams & Dayparting** | `GET /api/team`, `POST /api/team`, `DELETE /api/team/:id`, `GET /api/schedules`, `PUT /api/schedules` |

---

## Deployment

### Docker
```bash
docker build -t menubase .
docker run -p 4000:4000 --env-file .env menubase
```

### Continuous Integration
A GitHub Actions workflow template is included at [`docs/ci.yml.example`](docs/ci.yml.example) (`npm ci`, `npm audit --audit-level=high`, `npm run typecheck`, `npm test`, and `npm run build`). Move it to `.github/workflows/ci.yml` to activate automated checks on every push and PR to `main`.

### Scaling Beyond Single-Instance SQLite
Use [`server/postgres/schema.sql`](server/postgres/schema.sql) for PostgreSQL migration, mount persistent object storage (Azure Blob / S3) for dish photos, and implement [`DeliveryConnectorAdapter`](server/src/connectors/adapter.ts) for Petpooja, UrbanPiper, or direct Swiggy/Zomato partner APIs.

---

## License

Private / All rights reserved unless otherwise specified by the repository owner.
