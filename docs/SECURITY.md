# Security review — OWASP Top 10 (2021)

Reviewed in Phase 10 against the code as it stands. Each item lists what protects the platform,
where it lives, and what was changed or remains open. Automated checks are named so they can be
re-run: `pnpm test` (API integration tests), `pnpm --filter @codeforge/e2e e2e` (Playwright, under the
production Content-Security-Policy) and `pnpm audit --prod`.

## A01 Broken access control

- Every LEARN content route declares its rule (`@ContentAccess` / `@OutlineOnly`); a meta-test
  fails if a route is added without one. Entitlements are checked on the server for videos, PDFs,
  quizzes, live classes and chat (`ContentAccessGuard`).
- Students can reach only their own orders, invoices, certificates, data exports and sessions:
  every query is scoped by the signed-in user's id (tests: another student gets 404).
- ADMIN routes require a staff session and named permissions (`@RequirePermissions`, all-of);
  tests cover a role without the permission receiving 403 for each area.
- Quiz answers never reach the browser before the student answers that question.

## A02 Cryptographic failures

- HTTPS everywhere in production (Caddy, automatic certificates); HSTS with preload on every
  response from all four hosts.
- Passwords: argon2id (m = 19 MiB, t = 2, p = 1, OWASP baseline), rehashed when parameters change.
- Session ids, reset and verification tokens: random 256-bit values; only their SHA-256 hashes are
  stored. Staff TOTP secrets are encrypted with AES-256-GCM (`ENCRYPTION_KEY`).
- Cookies are `HttpOnly`, `SameSite=Lax`, `Secure` and `__Host-` prefixed in production, and each
  belongs only to its own host (D9).
- Data exports are stored in the private bucket and served only to their owner for 7 days.

## A03 Injection

- All input is validated with zod before use; database access is through Prisma with bound
  parameters. No `$queryRawUnsafe` / `$executeRawUnsafe` with user input (the only raw SQL is
  parameterised template SQL).
- No HTML is built from user text: React escapes output; Markdown (legal pages, FAQs) is rendered
  through an allow-list renderer; the two `dangerouslySetInnerHTML` uses are a server-generated QR
  code SVG and JSON-LD with `<` escaped.
- CSV exports neutralise cells that a spreadsheet would run as a formula (`=`, `+`, `-`, `@`).
- Email templates escape every value.

## A04 Insecure design

- Business rules live on the server: video completion (watched segments plus plausible elapsed
  time), sequential unlocking, quiz pass/fail, coupon and GST maths, entitlements, leaderboard,
  chat moderation. The browser is never trusted (CLAUDE.md).
- Payments count only after a Razorpay webhook with a valid signature, processed idempotently;
  amounts are checked against the order.
- Abuse limits: per-IP and per-account rate limits on every sign-in step, registration, password
  reset, enquiries, coupon checks, certificate verification, data requests, checkout, heartbeats
  and chat; Turnstile on public forms; referral flags for the same mobile number or device.

## A05 Security misconfiguration

- Phase 10: security headers on every response. API: `X-Content-Type-Options`, `X-Frame-Options`,
  `Referrer-Policy: no-referrer`, `Content-Security-Policy: default-src 'none'`,
  `Cross-Origin-Resource-Policy`, HSTS and `Cache-Control: private, no-store` on everything that
  is not public. Web apps: the same plus `Permissions-Policy` (camera and microphone only in the
  ADMIN live studio) and a Content-Security-Policy (D15): per-request nonces with
  `'strict-dynamic'` on LEARN and ADMIN, a strict static policy on SITE. The end-to-end tests fail
  on any CSP violation.
- The API refuses to start in production with development settings (fake payments, local video,
  test email, missing Turnstile, staff two-factor switched off, default secrets).
- Containers run as the unprivileged `node` user with `no-new-privileges`; the API's file system
  is read-only; Postgres and Redis are on an internal network with no route to the internet and
  are not published; Redis requires a password.
- `X-Powered-By` and Caddy's `Server` header are removed.

## A06 Vulnerable and outdated components

- `pnpm audit --prod` (Phase 10): one high-severity advisory in `effect` (used by Prisma's CLI
  configuration loader) fixed with a pinned override (`pnpm-workspace.yaml`). One moderate
  advisory remains in `minimatch` inside ESLint's TypeScript parser: development tooling only, not
  shipped; it clears when `eslint-config-next` moves to ESLint 10 (see "Still incomplete").
- All dependencies are pinned to exact versions; new tools were chosen from releases at least two
  weeks old.

## A07 Identification and authentication failures

- Students: email verification before purchase, progressive lockout after repeated wrong
  passwords, sessions limited per account (oldest signed out), "new sign-in" emails for unknown
  devices, sign out everywhere, and every session ended on a password change or reset.
- Staff: separate host and cookie, mandatory TOTP two-factor (enforced in production), optional IP
  allow-list, idle and absolute session timeouts.
- Blocked or deleted students are refused at sign-in and on every request.

## A08 Software and data integrity failures

- Razorpay and LiveKit webhooks are verified (HMAC and JWT respectively) against the raw request
  body; Razorpay events are stored once and processed idempotently.
- Uploads are checked by their content (magic bytes), not their name or declared type, and limited
  in size.
- The lockfile is frozen in Docker builds (`pnpm install --frozen-lockfile`).

## A09 Security logging and monitoring failures

- Every ADMIN action is recorded in the audit log with before/after values, staff member, IP and
  browser (viewer and CSV export in ADMIN).
- Sign-in attempts are logged with their outcome; webhook failures and email errors are logged.
- Structured JSON logs from Caddy and the API; `/health` reports the database and Redis.
- Open: error tracking (Sentry) is not wired in yet (see README "Still incomplete").

## A10 Server-side request forgery

- The API makes outbound requests only to fixed hosts (Razorpay, VdoCipher, Cloudflare Turnstile,
  LiveKit, S3, the email provider). No URL supplied by a user is ever fetched.

## Client IP and rate limits

Caddy replaces any `X-Forwarded-For` a browser sends with the real client address (no trusted
proxies are configured), and the API trusts exactly one proxy hop. This closes the Phase 2 note
that a spoofed `X-Forwarded-For` could dodge per-IP limits when the apps were reachable directly.
In production the apps and the API are reachable only through Caddy.
