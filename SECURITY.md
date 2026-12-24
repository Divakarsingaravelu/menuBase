# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in MenuBase, please report it privately to the repository owner rather than opening a public issue. Include:
- Affected endpoint or file path
- Steps to reproduce
- Potential impact

## Built-In Security Controls

- **Authentication:** `HttpOnly`, `SameSite=Lax`, `Secure` (production) JWT session cookies (`24h` TTL) with server-side `token_version` revocation on logout and password reset. No JWTs stored in `localStorage`.
- **Authorization:** Every protected API endpoint verifies `requireAuth` and scopes queries by the authenticated `user_id`; RBAC routes enforce `requireRole(...)`.
- **Billing Integrity:** Server-derived Razorpay amounts, timing-safe HMAC-SHA256 verification on payment callbacks and raw-body webhooks, duplicate `event_id` idempotency, replay guards, and webhook amount/currency checks. Test billing is locked out (`403`) in production unless `ALLOW_TEST_BILLING=true`.
- **Upload & Output Safety:** Magic-byte validation on PDF/image menu uploads and PNG/JPEG/WebP dish photos, UUID filenames, `X-Content-Type-Options: nosniff`, `CSP: default-src 'none'` on uploaded assets, parameterized SQLite queries, and CSV formula-injection neutralization.
- **Headers & Abuse Protection:** `helmet` strict CSP (no `'unsafe-inline'` in `script-src`), explicit `ALLOWED_ORIGINS` CORS allowlist, `trust proxy` in production, and scoped rate limits for auth, OCR, AI enhancer, billing, and backup exports.
- **Dependencies & CI:** `npm audit --audit-level=high` is configured in `docs/ci.yml.example` (move to `.github/workflows/ci.yml` to enable automated checks on push/PR).
