# Webwright Academy

Online academy for full-stack web development — JavaScript and TypeScript, HTML and CSS, React,
Node.js, SQL databases, REST APIs, testing and deployment. Recorded lectures with a short test after
each, live classes, verifiable certificates, and the payments, referrals and leaderboard around them.

- Product specification: [docs/SPEC.md](docs/SPEC.md)
- Plan decisions (questions answered, D1–D13): [docs/DECISIONS.md](docs/DECISIONS.md)
- Engineering and design rules: [CLAUDE.md](CLAUDE.md)
- Hosting guide (Vercel, Supabase, Railway): [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)

## Live demo

| App              | Address                                               |
| ---------------- | ----------------------------------------------------- |
| Public site      | https://site-sooty-five-44.vercel.app                 |
| Student platform | https://learn-gules-rho.vercel.app                    |
| Admin panel      | https://admin-flax-seven-86.vercel.app                |
| API health       | https://codeforgeapi-production.up.railway.app/health |

The demo runs with `DEMO_MODE=true`: **no real payments and no emails**. Checkout shows a
"Simulate payment" button, new accounts are treated as confirmed, and videos use the development
player. Anyone can create a student account on the student platform; the admin panel is for
staff only.

## Repository layout

| Path                  | What it is                                                             | Local URL             |
| --------------------- | ---------------------------------------------------------------------- | --------------------- |
| `apps/site`           | Public site (Next.js) → webwrightacademy.com                           | http://localhost:3000 |
| `apps/learn`          | Student platform (Next.js) → learn.webwrightacademy.com                | http://localhost:3001 |
| `apps/admin`          | Admin panel (Next.js) → admin.webwrightacademy.com                     | http://localhost:3002 |
| `services/api`        | NestJS API, auth, chat, webhooks, workers → api.webwrightacademy.com   | http://localhost:4000 |
| `packages/db`         | Prisma schema, migrations, seed, client factory (used by the API only) |                       |
| `packages/ui`         | Design system — Radix primitives restyled to CLAUDE.md                 |                       |
| `packages/validation` | Zod schemas and domain constants shared by frontends and API           |                       |
| `packages/config`     | Shared tsconfig, ESLint configs and Tailwind design tokens             |                       |

The three Next.js apps never talk to the database. All data goes through `services/api`.

## Getting started

### Prerequisites

- **Node.js 24.15 or later** (24.13 works with warnings — some dev tools declare ≥ 24.15).
- **pnpm 10** via Corepack. The exact version is pinned in `package.json`:
  ```sh
  corepack enable pnpm
  # If that needs admin rights on Windows, install the shim in your user npm folder instead:
  corepack enable pnpm --install-directory "$env:APPDATA\npm"
  ```
- **Docker Desktop** (running).

### First run

```sh
pnpm install

# 1. Environment files (local values only; real secrets never go in git)
cp .env.example .env
cp packages/db/.env.example packages/db/.env
cp services/api/.env.example services/api/.env      # then set SESSION_SECRET and ENCRYPTION_KEY (commands are in the file)
cp apps/site/.env.example  apps/site/.env.local
cp apps/learn/.env.example apps/learn/.env.local
cp apps/admin/.env.example apps/admin/.env.local

# 2. Infrastructure: Postgres, Redis, S3-compatible storage, Mailpit
docker compose up -d

# 3. Build shared packages, create the schema, load demo data
pnpm build --filter=@codeforge/db...
pnpm db:migrate
pnpm db:seed

# 4. Run everything (site, learn, admin, api) with hot reload
pnpm dev
#    ...or, on a machine with 8 GB of RAM or less, the API plus one app:
pnpm dev:site    # or dev:learn / dev:admin
```

Three Next.js dev servers plus the API's watch compiler need several GB between them. If one runs
out of memory it exits with code 134, and plain `pnpm dev` then stops every other task too — the
open browser tab shows a `ChunkLoadError`. Use the per-app scripts (they also keep running if one
task fails), then restart and reload the page.

Check: http://localhost:4000/health should return `{"status":"ok", ...}` with database and Redis checks.

### Local services

Host ports are deliberately not the defaults, so they do not clash with another Postgres, Redis or
Mailpit on your machine. Change them in the root `.env` if needed (and the matching URLs in
`services/api/.env` and `packages/db/.env`).

| Service                 | Host port | Notes                                                                     |
| ----------------------- | --------- | ------------------------------------------------------------------------- |
| PostgreSQL 16           | 5440      | user `codeforge`, database `codeforge`                                    |
| Redis 7                 | 6390      |                                                                           |
| Object storage (S3 API) | 9010      | RustFS; bucket `codeforge-private` is created automatically               |
| Storage console         | 9011      | http://localhost:9011 — `codeforge_local` / `codeforge_local_secret_only` |
| Mailpit SMTP            | 1030      |                                                                           |
| Mailpit inbox           | 8030      | http://localhost:8030 — every email sent locally lands here               |

**Why RustFS and not MinIO:** MinIO no longer publishes container images. RustFS is an
S3-compatible, Apache-2.0 replacement. The API only speaks the S3 protocol, so production uses
Amazon S3 (or any S3-compatible store) with no code change.

### Demo data (from `pnpm db:seed`)

The seed wipes and recreates all tables. It refuses to run when `NODE_ENV=production`.

| Account                             | Password (from `packages/db/.env`)                | Notes                                   |
| ----------------------------------- | ------------------------------------------------- | --------------------------------------- |
| `admin@codeforge.local`             | `SEED_ADMIN_PASSWORD`                             | Super Admin (TOTP enrolment in Phase 2) |
| `faculty@codeforge.local`           | `SEED_ADMIN_PASSWORD`                             | Faculty role, hosts live classes        |
| `aditi.rao@example.com` and 13 more | `SEED_STUDENT_PASSWORD`/ 'Student-Local-Only-2026 | Students in every access state          |

Also seeded: one published course (2 chapters × 3 sub-chapters, 6 questions each, written on
JavaScript essentials and React fundamentals), five coupons (`LAUNCH20`, `TEAM1000`, `FIRST10`, `EXPIRED15`, inactive
`STAFF100`), FAQs, 12 draft legal pages, settings, a past live class with attendance and moderated
chat, an upcoming live class, referrals with disabled reward rules, three enquiries, and three
paid orders with specimen invoices `CFA/26-27/00001`–`00003` (Aditi Rao, Sneha Iyer, Rahul Mehta
with `FIRST10`). Students who can buy the course: `rohan.das@example.com` (no access) and
`farah.khan@example.com` (access expired).
Quiz history is built so that each leaderboard tie-break in SPEC §2.7 has a case — the expected
order is documented at the top of `packages/db/prisma/seed.ts`.

### Component specimen

In development, http://localhost:3000/kit (site palette) and http://localhost:3002/kit (admin
palette) show every `packages/ui` component. These routes return 404 in production builds.

## Authentication (Phase 2)

### How requests reach the API

LEARN and ADMIN never call `api.webwrightacademy.com` from the browser. Each app proxies
`/api/*` to the API (Next.js rewrite to `API_INTERNAL_URL`), so session cookies are host-only on
that app's own domain. Server Components call the API directly and forward the visitor's cookies.
SITE calls the API cross-origin (CORS allow-list) for public forms only.

### Students (LEARN)

| Flow             | Behaviour                                                                                                                                                                                    |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Register         | Turnstile; consent rows tied to the current Terms/Privacy version; optional referral code (flagged if same mobile or device as the referrer); signs in and emails a verification link (48 h) |
| Sign in          | argon2id; "Keep me signed in" = 30-day persistent cookie, otherwise a browser-session cookie with a 12-hour idle timeout                                                                     |
| Lockout          | 5 wrong passwords → 15-minute pause for that email; 50 attempts per IP per 15 minutes                                                                                                        |
| Device limit     | `auth.maxActiveSessions` setting (default 1): a new sign-in ends the oldest session                                                                                                          |
| New-device email | Sent when a device signs in for the first time, or when an older session was ended                                                                                                           |
| Forgot / reset   | Same response for unknown emails; single-use 30-minute link stored as a SHA-256 hash; reset ends every session and emails a confirmation                                                     |
| Account security | `/account/security`: signed-in devices, sign out of other devices, change password                                                                                                           |

Sessions live in Redis (`sess:student:<sha256>`) and are mirrored in `UserSession` for the
device limit and the session list. The raw session token exists only in the cookie.

### Staff (ADMIN)

1. Password (same lockout rules) → a 10-minute pending session.
2. First sign-in: set up TOTP (QR code + manual key), confirm a code, save 10 one-time recovery
   codes. Later sign-ins: 6-digit code or a recovery code. Codes cannot be replayed; five wrong
   codes end the pending sign-in.
3. On success the pending session is replaced by a new one (2-hour idle, 12-hour maximum).

Every admin route checks: live session, two-factor complete, account active, optional IP
allow-list (`security.adminIpAllowList`, exact IPs or IPv4 CIDR), and role permissions via
`@RequirePermissions('area.action')` (`*` and `area.*` wildcards). TOTP secrets are stored
AES-256-GCM-encrypted with `ENCRYPTION_KEY`.

### Local development notes

- Emails go to Mailpit: http://localhost:8030.
- Turnstile: leave `TURNSTILE_SECRET_KEY` and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` empty to skip the
  check locally, or use Cloudflare's always-pass test keys shown in the `.env.example` files.
  Production refuses to start without a secret.
- Staff two-factor can be switched off for local development with `ADMIN_REQUIRE_TOTP=false` in
  `services/api/.env` (staff then sign in with email and password only; roles, lockout and the IP
  allow-list still apply). The API refuses to start in production with it off. With it on, seeded
  staff accounts set up TOTP on their first sign-in.

### Production requirement — client IP

Rate limits and audit logs use the client IP from `X-Forwarded-For`. The Next.js `/api` proxy
passes that header through **without appending** the caller's address, so LEARN and ADMIN must sit
behind a load balancer or CDN that sets or appends the real client IP (for example Nginx
`proxy_set_header X-Forwarded-For $remote_addr;` at the edge). With that in place,
`TRUST_PROXY_HOPS=1` makes the API read the edge-supplied address. This is configured in Phase 10.
Account-level protections (per-email lockout, Turnstile, per-address reset limits) do not depend on IP.

## Public site (Phase 3)

Pages: Home, Courses, Course detail, Faculty, Pricing (live coupon check), Questions (FAQ), Contact,
Verify a certificate, Legal index and 12 legal pages, and a 404 page. Data comes from the API's
public endpoints (`/v1/public/*`). Pages are regenerated every 5 minutes (every minute where
offers appear); certificate results are rendered on every request.

| Endpoint                           | Purpose                                                                       |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| `GET /v1/public/courses[/:slug]`   | Published courses: titles, durations, price breakup — no video ids or answers |
| `GET /v1/public/faculty`, `/faqs`  | Published faculty profiles and FAQs                                           |
| `GET /v1/public/legal[/:slug]`     | Latest published version of each policy, or the latest draft before that      |
| `GET /v1/public/offers`            | Coupons flagged "show on pricing page" that are active and in date            |
| `POST /v1/public/coupons/validate` | Live coupon check (30 per 10 minutes per address)                             |
| `POST /v1/public/enquiries`        | Contact form: Turnstile → enquiry (ADMIN inbox) → acknowledgement email       |
| `GET /v1/public/certificates/:id`  | Verify by certificate number or QR id                                         |

**Pricing maths** (`packages/validation/src/pricing.ts`, shared with checkout in Phase 5): a coupon
reduces the taxable value and GST is charged on the reduced amount; an inclusive price with no
coupon totals exactly the list price. All amounts are integer paise. To be reviewed by the firm's
GST professional.

**Legal pages** are first drafts for India in `packages/db/prisma/legal-drafts.ts`. Each is shown
with "DRAFT — to be reviewed by legal counsel before publishing" until a reviewed version is
published from ADMIN (Phase 4). Every `[square-bracketed]` placeholder must be completed.

**Details still to supply** (Settings table, editable in ADMIN from Phase 4): legal entity name,
GSTIN, registered address, Grievance Officer name and phone, faculty profiles and photographs.
Until then the site says "to be added" rather than showing placeholder text.

**Cookies and analytics:** a cookie bar offers "Essential only" or "Allow analytics". Umami is
loaded only after consent, and only when `NEXT_PUBLIC_UMAMI_SCRIPT_URL` and
`NEXT_PUBLIC_UMAMI_WEBSITE_ID` are set. No Umami server runs locally yet.

**SEO:** per-page titles and canonical URLs, an Open Graph image, `/sitemap.xml`, `/robots.txt` and
structured data (EducationalOrganization, Course, FAQPage). Certificate results are `noindex`.

**Copy check:** `pnpm check:copy` (also part of the site's lint) fails if a banned word from
CLAUDE.md appears in user-facing text.

## Admin content management (Phase 4)

ADMIN (`http://localhost:3002`) menu items are shown according to the signed-in role's
permissions; the API checks the same permissions on every request (`@RequirePermissions`), and
every change is written to the audit log with before/after values (password hashes, two-factor
secrets and tokens are removed first).

| Screen          | What it does                                                                                                                                                                                                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Courses         | Create courses (price in rupees, GST-inclusive or not, validity, faculty). Builder: chapters and sub-chapters with drag ordering (or ↑/↓ buttons for keyboard users), moving a sub-chapter between chapters, publish/unpublish                                                                          |
| Sub-chapter     | Link a VdoCipher video by id (title, length and readiness are fetched when `VDOCIPHER_API_SECRET` is set; otherwise enter minutes), upload study PDFs (checked by content, 25 MB max, stored privately in S3), and the 6-question test builder                                                          |
| Faculty         | Profiles, ordering, photograph upload (JPEG/PNG/WebP, 3 MB max) — shown on the public site                                                                                                                                                                                                              |
| Coupons         | Percentage or flat discounts, caps, minimum order, dates, usage limits, first-purchase only, show on pricing page; usage and amount given away. Code and type are fixed once a coupon has been used; used coupons can only be deactivated                                                               |
| Enquiries       | Inbox with status filters and search, assignment, internal notes, and email replies (sent through the email queue, kept with the enquiry)                                                                                                                                                               |
| Questions (FAQ) | Topics and questions with ordering, preview and show/hide                                                                                                                                                                                                                                               |
| Legal pages     | Versioned: each change is a new draft; published versions are never edited. Publishing needs the separate "Publish legal pages" permission, and a version not marked as reviewed by counsel keeps the draft notice                                                                                      |
| Staff and roles | Staff accounts with a one-time password shown once; disable, change role, reset password or two-factor. Roles are permission lists. Guards: you cannot disable yourself or change your own role, the last active Super Admin cannot be removed, and you cannot remove "Manage staff" from your own role |
| Audit log       | Filter by action and record type, expand before/after, page back through older entries                                                                                                                                                                                                                  |
| Settings        | Company details (printed on invoices), grievance officer, SAC code and GST rate, failed attempts before re-watch, top playback speed, devices per student, certificate signatory, admin IP allow-list (refuses a list that would exclude your current address)                                          |

**Rules enforced by the API** (tested in `services/api/test/admin.int.test.ts`):

- A sub-chapter can be published only with a ready video and, if required, a published test of
  exactly 6 questions; each question has 4 distinct options and exactly one correct answer.
- Changing a question's options or correct answer after students have answered it archives the old
  version and creates a new one, so past attempts stay as they were; rewording edits in place.
- Reordering sends the full list of ids; a stale list (someone else changed it) is refused with
  "reload and try again".
- Sub-chapters with student progress or test attempts cannot be deleted — unpublish them instead.
- PDFs and photographs are checked by their first bytes, not the file name.

**VdoCipher:** set `VDOCIPHER_API_SECRET` in `services/api/.env` to look up videos. Without it,
choose "Local file (dev only)" and enter the running time by hand; local playback arrives with the
player in Phase 6.

## Payments, access and GST invoices (Phase 5)

**Flow.** SITE "Enrol" or LEARN "Subscribe" → `/checkout?course=…&coupon=…` (LEARN) → billing state,
optional GSTIN, coupon, live price breakup → the API creates the order and a Razorpay order →
Razorpay Checkout → **Razorpay's signed webhook** marks the order paid → access, invoice and
receipt email. The browser's "payment succeeded" callback is never trusted; the order page waits
for the webhook.

| Rule                      | Where it is enforced                                                                                                                                                                                                   |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Webhook authenticity      | HMAC-SHA256 of the exact request body with `RAZORPAY_WEBHOOK_SECRET`, compared in constant time                                                                                                                        |
| Idempotency               | Each Razorpay event id is stored once (`WebhookEvent`); the order row is locked while it is fulfilled; an order already paid is left alone. Duplicate, repeated and simultaneous webhooks give one access, one invoice |
| Amount check              | The captured amount and currency must equal the order total, or nothing is granted (logged as `amount_mismatch`)                                                                                                       |
| Before paying             | Confirmed email, accepted Terms (consent recorded with the policy version), course published, coupon valid for this student (first purchase, once per student), no running access unless within 30 days of its end     |
| 100% coupon (decision D4) | No Razorpay payment; access is granted at once (`COUPON_FULL`) with a ₹0 invoice that shows the discount                                                                                                               |
| Renewal                   | A purchase during the last 30 days of access starts when the current access ends, so no paid days are lost                                                                                                             |
| Subscription gating       | `ContentAccessGuard` on every LEARN content route: published content and an active entitlement, else 403. A test fails if a content route is added without an access rule                                              |

**Tax.** Supplier details, SAC and rate come from ADMIN Settings. CGST + SGST when the place of
supply is the company's state, otherwise IGST; with a buyer GSTIN the place of supply is the GSTIN's
state. A coupon reduces the taxable value. Invoices are numbered `CFA/26-27/00001` and credit notes
`CN/26-27/00001`, consecutively per Indian financial year (1 April, IST), without gaps (the number is
taken inside the payment transaction). The maths is in `packages/validation/src/pricing.ts` and
`invoicing.ts` with unit tests. **To be reviewed by the firm's GST professional.**

**Invoices and credit notes** are PDFs (pdf-lib, IBM Plex fonts under the SIL Open Font Licence in
`services/api/assets/fonts`), stored privately in S3 and emailed with the receipt by a BullMQ worker.
Until the company details are saved in Settings, documents are marked **SPECIMEN**; in production,
checkout stays closed until they are.

**Refunds (ADMIN → Payments and invoices).** Needs the "Issue refunds and credit notes" permission
(Super Admin by default). Refund through Razorpay (completed by Razorpay's `refund.processed`
webhook) or record money returned another way. Each refund issues a credit note, optionally ends
access, and is audited; partial refunds are supported and the last one reverses the invoice exactly.
The dialog shows the refund policy (7 days, ≤10% watched) and how long ago the order was paid.
Students keep their invoices and credit notes after access ends (decision D5).

**Local payments.** `PAYMENT_PROVIDER=fake` (the default in `services/api/.env`): after "Pay", the
checkout shows **Simulate successful payment** / **Simulate declined payment**. These send the
webhook Razorpay would send, signed with your webhook secret, through the same checks. Production
refuses `fake`.

**Razorpay test mode** (optional):

1. In the Razorpay dashboard (test mode) create API keys and a webhook for `payment.captured`,
   `payment.failed`, `order.paid`, `refund.processed` and `refund.failed`, with a secret.
2. Razorpay must reach your machine: run a tunnel such as `cloudflared tunnel --url http://localhost:4000`
   and use `https://<tunnel>/v1/webhooks/razorpay` as the webhook URL.
3. In `services/api/.env`: `PAYMENT_PROVIDER=razorpay`, `RAZORPAY_KEY_ID=rzp_test_…`,
   `RAZORPAY_KEY_SECRET=…`, `RAZORPAY_WEBHOOK_SECRET=<the webhook secret>`, then restart the API.

Production refuses `rzp_test_` keys. When the Content-Security-Policy is added (Phase 10), LEARN must
allow `https://checkout.razorpay.com` (script) and `https://api.razorpay.com` (frame), and for the
player `https://player.vdocipher.com` (script and frame).

## Learning experience (Phase 6)

LEARN pages: course outline with progress (`/courses/<slug>`), the sub-chapter page with the player,
study PDFs and the test (`/courses/<slug>/<id>`), the PDF viewer, and the dashboard. The rules are
pure functions in `packages/validation/src/learning.ts` (unit-tested) and are enforced by the API;
the browser only mirrors them for a smooth experience.

| Rule (SPEC)                        | How it is enforced                                                                                                                                                                                                                                 |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No skipping ahead (§2.5)           | The player reports every 10 s. The server counts an advance as watched only if it is no faster than real time × the admin maximum speed; a jump past the furthest watched point is refused and the player is sent back. Rewinding is allowed       |
| Completion (§2.5)                  | ≥ 98% of the duration in server-verified segments **and** real watching time ≥ duration ÷ max speed × 0.9. Only intervals of accepted watching count as real time, and two tabs never count the same seconds twice                                 |
| Maximum speed, pause on hidden tab | Admin settings; the player clamps the speed and the server ignores anything faster                                                                                                                                                                 |
| Resume                             | From the last position (from the start once the end has been reached)                                                                                                                                                                              |
| Sequential unlocking (§2.5)        | A required sub-chapter opens when every earlier required one is complete (video + test), so chapter K+1 waits for all of chapter K. Optional items such as recordings (decision D1) are always open. Recomputed from the current structure (D2)    |
| Test (§2.6)                        | The server draws 3 of the 6 questions and shuffles their options (crypto randomness). Answers are checked one at a time and locked; the correct option and explanation are sent only after a wrong answer. Pass with 2 of 3; a retake draws afresh |
| Rewatch after N failures (§2.6)    | After N consecutive failures (admin setting, default 3) the watched record is reset and the test stays closed until the lecture has been watched again in full                                                                                     |
| PDFs (§2.4, D8)                    | Streamed through the API only to subscribers with the sub-chapter open, stamped on every page with the student's name, email and date; shown in a pdf.js viewer with no download or print control                                                  |
| Watermark (§2.4)                   | Name, masked mobile and time moving over the player (and VdoCipher's own moving text watermark, which stays visible in its full-screen mode)                                                                                                       |

Screen capture cannot be prevented on every device: DRM, the moving watermark, the PDF stamp and
the Terms are the layered control.

**Heartbeats** update a working copy of progress in Redis under a short per-student lock (decision
D10), written to Postgres every 30 seconds, on completion and when the page closes. Test answers
take the same lock, so a rewatch reset cannot be overwritten by a player left open in another tab.

**Video sources.** VdoCipher (one-time playback tokens, 5 minutes) when `VIDEO_PROVIDER=vdocipher`
and `VDOCIPHER_API_SECRET` are set. Locally, sub-chapters linked as "Local file (dev only)" play the
MP4 stored at that key in the private bucket (with byte ranges for seeking); when no file is stored —
as for the seeded course — the player runs a **silent timer** of the lecture's length, so every rule
above can be tested without VdoCipher. Production refuses the development provider.

**Testing quickly.** The seeded lectures are 16–25 minutes (about 11–17 minutes at 1.5×). To try
the flow faster, relink a sub-chapter's video in ADMIN as "Local file (dev only)" with a running
time of 1 minute.

## Live classes and chat (Phase 7)

**Flow.** ADMIN → Live classes → _Schedule a class_ (course, time, duration, host). Subscribers
are emailed 24 hours and 15 minutes before (a BullMQ job checks every minute; a class scheduled at
short notice gets only the 15-minute reminder) and can add the class to their calendar (`.ics`).
The host opens the **studio**, checks camera and microphone, presses **Go live**, can share the
screen and start a recording, and ends the class. Students open `/live/<id>` in LEARN: a
countdown, then the class opens by itself when it goes live.

| Rule (SPEC)                  | How it is enforced                                                                                                                                                                                                                                                          |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Subscribers only (§2.8)      | The class page, calendar file, LiveKit token and chat ticket all require an active subscription to the class's course (`ContentAccessGuard`)                                                                                                                                |
| Watch and listen only (§2.8) | Student tokens can subscribe but never publish (no camera, microphone, screen or data) and are hidden from other viewers. The host's token can publish camera, microphone and screen; only the host or a Super Admin can run the studio                                     |
| Watermark (§2.8)             | Name, masked mobile and time moving over the live player, as on recorded lectures                                                                                                                                                                                           |
| Chat (§2.9)                  | Socket.IO with the Redis adapter. One message per 3 seconds per student, 500 characters, word filter (D12, list editable in Settings), staff messages badged. Messages are stored in Postgres                                                                               |
| Moderation (§2.9)            | Mute for the session or permanently, unmute, delete, pin (staff messages only, one at a time), slow mode, pause chat, remove from the class (D7: disconnected and cannot rejoin that class). All checked on the server, recorded as moderation actions and in the audit log |
| Attendance                   | From LiveKit's signed webhooks (`participant_joined` / `participant_left`), stored once per event. Analytics merge each student's connections, so two tabs count once                                                                                                       |
| Recording                    | LiveKit Egress writes an MP4 to private storage; when it finishes the class can be attached to a chapter as an **optional draft sub-chapter** (D1) — with a VdoCipher id in production, or the file itself locally                                                          |

**ADMIN analytics** per class: unique viewers, peak at once, average watch time, minutes per
student, viewers now (while live), and CSV exports of attendance and the chat transcript (deleted
messages are kept and marked).

**Chat connection.** LEARN and ADMIN fetch a one-time ticket (60 seconds) through their own `/api`
proxy, then connect to the API's Socket.IO namespace `/live` at `NEXT_PUBLIC_API_URL`, so session
cookies stay host-only (decision D9). Going live, ending and cancelling are pushed to open pages at
once.

**Local LiveKit.** `docker compose up -d` now also starts `livekit` (signalling on
`ws://localhost:7890`, media on 7891/TCP and 7892/UDP; config in `infra/livekit/livekit.yaml`).
Its webhooks go to the API on the host (`http://host.docker.internal:4000/v1/webhooks/livekit`).
Recording needs the Egress service, about 1.3 GB and memory-hungry, so it is opt-in:
`docker compose --profile recording up -d`. Without it, "Start recording" explains that the
recording service is not running.

**Production.** Set `LIVEKIT_URL`, `LIVEKIT_PUBLIC_URL` (`wss://`), `LIVEKIT_API_KEY` and
`LIVEKIT_API_SECRET` (LiveKit Cloud or a self-hosted server), and point the LiveKit webhook at
`https://api.webwrightacademy.com/v1/webhooks/livekit`. The API refuses to start in production
without them. The Content-Security-Policy (Phase 10) must allow the LiveKit host for WebSocket
and media connections.

## Certificates, leaderboard and referrals (Phase 8)

**Certificates (SPEC §2.10).** When a student passes the test that completes the last required
sub-chapter of a course (optional live recordings do not count), the API issues the certificate
in the same request that recorded the pass. A student confirms the spelling of their name once
(LEARN → Certificates); until then the finished course waits on that page and the dashboard.
After confirmation the name is locked and only staff can correct it.

| Rule                      | How it is enforced                                                                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Number                    | `CFA-YYYY-000001`, from the gap-free `CERT` series per calendar year, issued inside a transaction with the student row locked (one valid certificate per course)         |
| Verification              | A random 16-character id, printed as a QR code that opens `webwrightacademy.com/verify/<id>`. The page shows valid, or revoked with the date                             |
| PDF                       | A4 landscape (pdf-lib, Source Serif 4 and IBM Plex), signature and seal uploaded in ADMIN, signatory from Settings. Rendered once and stored privately; emailed on issue |
| Revocation and correction | ADMIN → Certificates: revoke with a reason, or reissue with a corrected name (the old one is revoked, the new one gets a new number). Both are audited                   |
| Access                    | Students download only their own certificates, also after access ends (D5), never once revoked                                                                           |

**Leaderboard (SPEC §2.7, D6).** One point per correct answer on the first attempt at each test.
Ties go to higher accuracy, then more sub-chapters completed, then whoever reached the score
first; tied students share a rank. Test accounts, blocked or deleted students and students
excluded in ADMIN are not ranked. Each course has an all-time board and a monthly board (the
calendar month in IST). Boards are cached in Redis as sorted sets, refreshed after every first
attempt and rebuilt from Postgres every night at 02:30 IST (BullMQ job scheduler) or on demand
in ADMIN. If the cache is empty the board is built on the next read. Students see the top 50 plus
their own rank, under their first name and surname initial or a nickname they choose.

**Referrals (SPEC §2.11).** Every student has a code and a registration link
(`/register?ref=CODE`). Attribution happens at registration; a referee with the referrer's mobile
number or device is flagged. A referral becomes _subscribed_ on the referee's first paid order (a
₹0 order does not count) and _void_ if that order is refunded in full. Reward rules (access
extension, single-use discount coupon, cashback) exist but **start switched off**; nothing is
rewarded until ADMIN switches a rule on. When on, extensions and coupons are given automatically;
cashback stays pending until the accounts team pays it and marks it given. Rewards for a flagged
referral are held until staff clear the flag.

**Pages.** LEARN: `/certificates`, `/leaderboard` (with the nickname setting), `/referrals`, and
a rank line per course on the dashboard. ADMIN → Students: Certificates (with signature/seal
upload and a specimen preview), Leaderboard (exclude, include, rebuild), Referrals (flags, void,
reward rules and pending rewards).

## Admin analytics and student 360° (Phase 9)

**Dashboard** (ADMIN home, needs `analytics.read`). Money received today and this month (with
GST, net of refunds processed in the period), active subscribers, new registrations, completion
rate per course (students who finished every required sub-chapter, out of everyone who ever had
access), live classes now with viewers, upcoming classes, recent enquiries and pending data
requests. Four daily charts over 7, 30 or 90 days: money received, registrations, students who
watched a lecture, and refunds. Each chart can be shown as a table and the figures exported as
CSV. Days are Indian calendar days. Test accounts are left out of every figure.

**Students** (`students.read`). Search by name, email, mobile or referral code; filter by access
(subscribed now, access ended, never subscribed) and account state; export CSV. Each student's
profile shows:

| Tab                   | Contents                                                                                                                                       |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Access and payments   | Every access record (how it was given, dates, revocations), orders with invoices and refunds, certificates, referrals both ways, data requests |
| Progress              | Every sub-chapter of each course: state, % watched, watch time and playback sessions, test result, failures, rewatch flag                      |
| Test answers          | Every attempt with every answer: the question, the answer given, the correct answer (CSV export)                                               |
| Sign-ins and activity | Sessions (live or how they ended), sign-in attempts with outcome and IP, recent playback, live classes attended                                |

Actions (`students.write`, each one in the audit log): grant access without payment, change an
access end date, revoke access, sign out of every device, block (signs out everywhere, refuses
sign-in, takes the student off the leaderboard) and unblock, reset one sub-chapter's progress
(the watched record and test result are cleared and later sub-chapters lock again; past attempts
stay, so leaderboard points do not change), correct the name (certificates already issued are
reissued from Certificates), and remove from or return to the leaderboard.

**Quiz analytics** (`analytics.read`). Per sub-chapter: students, attempts, first-attempt pass
rate, pass rate over all attempts, average score and attempts per student. Hardest questions:
ranked by wrong %, leaving out questions answered fewer than a chosen number of times (default 5),
with the most often chosen wrong answer. Both export as CSV.

**CSV exports.** Students, a student's test answers, payments, certificates, referrals,
leaderboard (the whole ranking), enquiries, coupon usage, the audit log, live attendance and
chat, daily dashboard figures and both quiz reports. Every file starts with a byte-order mark so
spreadsheet programs show ₹ and Indian names correctly, and cells that a spreadsheet would run
as formulas are neutralised.

## Hardening (Phase 10)

**Security review.** `docs/SECURITY.md` goes through the OWASP Top 10 (2021) item by item. Changes
in this phase:

- Security headers on every response. The API sends `nosniff`, `DENY` framing, `no-referrer`, a
  block-everything CSP, HSTS in production and `Cache-Control: private, no-store` on everything
  not public. SITE, LEARN and ADMIN send HSTS, `Permissions-Policy` (camera and microphone only in
  the ADMIN live studio) and a Content-Security-Policy, built in `packages/config/security`.
  LEARN and ADMIN get a fresh nonce per request (`proxy.ts`) with `'strict-dynamic'`; SITE's
  pre-rendered pages get a strict fixed policy (decision D15).
- A per-IP ceiling (600 a minute) on the public catalogue reads, the only unauthenticated
  endpoints that had no limit.
- `pnpm audit --prod`: the high-severity advisory in `effect` (Prisma tooling) is fixed with an
  override; one moderate advisory remains in ESLint's dependencies (development only).
- Production email adapters (they were placeholders): Resend, Amazon SES and ZeptoMail over
  authenticated SMTP with TLS (`EMAIL_PROVIDER`, `SMTP_PASSWORD`, `SMTP_USER` for SES).

**Your data (DPDP).** LEARN → Account → Your data: a student asks for a copy of their data
(a JSON file with everything held about them, downloadable for 7 days) or for their account to be
deleted (password and the word DELETE required). Requests wait in ADMIN → Students → Data
requests, where staff prepare the export, carry out the deletion or reject the request with a
reason; the student is emailed each time. Deletion erases or anonymises the profile, progress,
test answers, sessions, sign-in history and live-class records and ends any access; invoices and
payments are kept for the GST retention period and certificates stay verifiable (decision D14).

**Accessibility.** axe-core (WCAG 2.1 A and AA rules) passes on 27 pages of the three apps at
375 px and 1280 px; fixes and remaining manual checks are in `docs/ACCESSIBILITY.md`.

**Performance.** Lighthouse on SITE (phone and desktop): performance 94–100, accessibility 100,
best practices 92–96, SEO 100 on every page. The home page's enquiry form now loads only when the
visitor scrolls near it. Course and legal pages render on their first visit and are cached for five
minutes (decision D16), so building never depends on the API.

**End-to-end tests.** `e2e/` (Playwright, run against production builds on separate ports and a
separate database; see `e2e/README.md`): register → confirm email → pay → watch → quiz →
certificate → public verification, plus the accessibility audit. Every page runs under the
production CSP; a violation fails the test.

## Deployment

**Managed hosting (recommended, and how the [live demo](#live-demo) runs):** the websites on
Vercel, the database and file storage on Supabase, the API and Redis on Railway, live classes on
LiveKit Cloud. Step-by-step guide: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

| Part                    | Where                                                                          |
| ----------------------- | ------------------------------------------------------------------------------ |
| SITE, LEARN, ADMIN      | Three Vercel projects (Root Directory `apps/site`, `apps/learn`, `apps/admin`) |
| API and background jobs | Railway, built from `services/api/Dockerfile`                                  |
| Redis                   | Railway                                                                        |
| PostgreSQL              | Supabase (session pooler, port 5432, verified with its CA certificate)         |
| File storage            | Supabase Storage through its S3-compatible API                                 |
| Live classes            | LiveKit Cloud                                                                  |
| Migrations              | GitHub Actions (`.github/workflows/db-migrate.yml`) on each push that adds one |

Free `*.vercel.app` and `*.up.railway.app` addresses work: LEARN and ADMIN reach the API through
their own `/api` path, so sign-in cookies stay on each app's address and no custom domain is
needed.

On Railway, set `RAILWAY_DOCKERFILE_PATH=services/api/Dockerfile` and the start command
`node dist/main.js`. Without them Railway builds with Railpack and fails with "Cannot find module
'@codeforge/validation'". The API checks its configuration at startup and stops with a list of
anything missing; the deploy logs show it.

**Your own server:** the production stack also runs on one Linux server with Docker: `docker-compose.prod.yml` brings up
Caddy (HTTPS for all four hosts, certificates renewed automatically), the three Next.js apps, the
API (which also runs the background jobs), PostgreSQL 16, Redis 7, a one-off migration step and a
daily database backup. External services: S3 storage (Mumbai), LiveKit Cloud, VdoCipher, Razorpay,
Cloudflare Turnstile and an email provider.

| Host                                       | Serves                   | Container |
| ------------------------------------------ | ------------------------ | --------- |
| webwrightacademy.com (and www, redirected) | SITE                     | `site`    |
| learn.webwrightacademy.com                 | LEARN                    | `learn`   |
| admin.webwrightacademy.com                 | ADMIN                    | `admin`   |
| api.webwrightacademy.com                   | API, webhooks, live chat | `api`     |

### 1. Server and DNS

- A Linux server in India (for example 4 vCPU, 8 GB RAM, 80 GB disk) with Docker Engine and the
  Compose plugin. Open ports 80 and 443 (TCP) and 443 (UDP) only.
- DNS: A (and AAAA if IPv6) records for the four hosts and `www`, all pointing at the server.

### 2. External services

| Service                          | What to create                                                                                                                                     | Where it goes                                      |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| AWS S3 (ap-south-1)              | A private bucket with versioning; an IAM user limited to that bucket                                                                               | `S3_*` in `api.env`                                |
| Email (ZeptoMail, Resend or SES) | A verified sending domain (SPF, DKIM, DMARC) and an SMTP key                                                                                       | `EMAIL_*`, `SMTP_*`                                |
| Cloudflare Turnstile             | A widget for the four hosts                                                                                                                        | site key in `.env.production`, secret in `api.env` |
| Razorpay                         | Live keys; webhook `https://api…/v1/webhooks/razorpay` for `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed` | `RAZORPAY_*`                                       |
| VdoCipher                        | An API secret                                                                                                                                      | `VDOCIPHER_API_SECRET`                             |
| LiveKit Cloud                    | A project; webhook `https://api…/v1/webhooks/livekit`; Egress to the S3 bucket                                                                     | `LIVEKIT_*`                                        |

### 3. Configure and start

```bash
git clone <repository> codeforge && cd codeforge
cp infra/production/.env.example .env.production          # hosts, passwords, public keys
cp infra/production/api.env.example infra/production/api.env  # secrets and providers
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.production logs -f api
```

The API refuses to start if a production rule is not met (development providers, missing
Turnstile, staff two-factor off, weak secrets) and says which. Migrations run automatically
(`migrate`) before the API starts.

First run only: create the roles, the first Super Admin, default settings and the legal drafts
(safe to repeat; it never changes existing data):

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm \
  -e BOOTSTRAP_ADMIN_EMAIL=you@webwrightacademy.com -e BOOTSTRAP_ADMIN_NAME="Your Name" \
  -e BOOTSTRAP_ADMIN_PASSWORD='a long password' migrate pnpm db:bootstrap
```

Then sign in to ADMIN, enrol two-factor, fill in the company and GST details, signatory, signature
and seal under Settings and Certificates, and have the legal drafts reviewed before publishing
them.

### 4. Updates

```bash
git pull
docker compose -f docker-compose.prod.yml --env-file .env.production build
docker compose -f docker-compose.prod.yml --env-file .env.production up -d
```

`migrate` applies new migrations, then the API and apps restart with the new images. Set
`RELEASE` to the git commit to keep earlier images for a quick rollback.

### 5. Backups and restore

The `backup` service writes a compressed dump to `./backups` every 24 hours and keeps 14 days.
Copy that folder off the server daily (for example with `aws s3 sync` from cron). Restore:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres \
  pg_restore --clean --if-exists -U codeforge -d codeforge < backups/codeforge-YYYYMMDD-HHMM.dump
```

Uploaded files (PDFs, photos, certificates, recordings) live in S3: keep bucket versioning on.

### 6. Checks after each deployment

- `https://api…/health` shows the database and Redis as `ok`.
- Sign in to ADMIN (two-factor), open the dashboard; buy a course with a 100% test coupon on LEARN;
  send a test enquiry from SITE; check the email arrives.
- Security headers: `curl -sI https://learn…/login` shows `Content-Security-Policy` with a nonce.

## Tests

`pnpm test` runs unit and integration tests. API integration tests use the running
docker-compose Postgres and Redis, with a separate `codeforge_test` database and Redis DB 15, so start
the infrastructure first (`docker compose up -d`). On machines with 8 GB of RAM, run
`pnpm turbo run test --concurrency=2`.

End-to-end, accessibility and Lighthouse checks against production builds live in `e2e/`; see
[e2e/README.md](e2e/README.md).

## Everyday commands

| Command                                      | What it does                                           |
| -------------------------------------------- | ------------------------------------------------------ |
| `pnpm dev`                                   | All apps with hot reload                               |
| `pnpm dev:site` / `dev:learn` / `dev:admin`  | The API plus one app (lighter on memory)               |
| `pnpm build`                                 | Production build of everything                         |
| `pnpm lint`                                  | ESLint in every package                                |
| `pnpm typecheck`                             | TypeScript in every package                            |
| `pnpm test`                                  | Vitest in every package                                |
| `pnpm format` / `format:check`               | Prettier                                               |
| `pnpm db:migrate`                            | Create/apply a migration after editing `schema.prisma` |
| `pnpm db:seed` / `db:reset`                  | Reload demo data / drop, re-migrate and re-seed        |
| `pnpm db:studio`                             | Prisma Studio                                          |
| `docker compose --profile api up -d --build` | Run the API in a container as well                     |

## Design system

Tokens live in `packages/config/tailwind/theme.css` (Tailwind v4 `@theme`; the admin palette
overrides in `admin.css`). Tailwind's default colours, large radii and shadows are reset, so
classes such as `bg-indigo-500`, `rounded-2xl` or `shadow-lg` produce nothing. Use the semantic
tokens: `bg-canvas`, `bg-surface`, `text-ink`, `text-ink-muted`, `border-rule`, `bg-primary`,
`text-accent-ink`, and the utilities `figures` (mono tabular numbers), `eyebrow` and
`prose-reading`.

## Build status

| Phase | Scope                                                                   | Status |
| ----- | ----------------------------------------------------------------------- | ------ |
| 1     | Foundation: monorepo, infra, design system, schema, seed                | Done   |
| 2     | Authentication: students (LEARN) and staff with mandatory TOTP (ADMIN)  | Done   |
| 3     | Public site: pages, legal drafts, coupons, enquiries, verification, SEO | Done   |
| 4     | Admin content management                                                | Done   |
| 5     | Payments, access gating, GST invoices, refunds and credit notes         | Done   |
| 6     | Learning experience: player, PDF viewer, quizzes, dashboard             | Done   |
| 7     | Live classes and chat                                                   | Done   |
| 8     | Certificates, leaderboard, referrals                                    | Done   |
| 9     | Admin analytics and student 360°                                        | Done   |
| 10    | Hardening and deployment                                                | Done   |

## Still incomplete

Everything the ten phase prompts asked for is built and tested, except where noted below. Before
launch:

**Built but not yet run against the real services** (each needs live accounts and keys):

- Razorpay live payments and refunds, VdoCipher DRM playback, the production email provider and
  Cloudflare Turnstile. The live demo replaces them with the payment simulator, the development
  video player, no email and a skipped check (`DEMO_MODE`).
- LiveKit Cloud is configured on the live demo; a live class and an Egress recording still need a
  first test.
- The SITE, LEARN and ADMIN Docker images (for the own-server option): the Dockerfiles and
  production compose are written and the compose file validates, but only the API image has been
  built. The managed hosting does not use them.

**Not built (in SPEC but not in the phase prompts):**

- ADMIN content: announcements to students (they are shown on the dashboard but can only be
  added directly in the database), editable email templates, homepage sections and branding.
- Error tracking (SPEC §4 "Sentry hooks"): structured logs and `/health` exist; Sentry is not wired in.
- A CI pipeline (lint, typecheck, tests, e2e on each push). Only database migrations run in
  GitHub Actions so far.

**Content and decisions for the academy:**

- Legal pages are first drafts: have them reviewed by counsel and published from ADMIN.
- Company, GSTIN, grievance officer, signatory, signature and seal are placeholders until entered
  in ADMIN → Settings and Certificates.
- Real course videos (VdoCipher ids), study PDFs, questions and faculty photographs.
- Reward amounts for referrals (all rules ship switched off).

**Checks still to do by a person:**

- A keyboard-only walk-through and a screen-reader pass (`docs/ACCESSIBILITY.md`).
- A load test of live classes (chat and many simultaneous viewers) before a large class.
- Copying `./backups` off the server, and a test restore.

**Pending technical decisions:** RustFS instead of MinIO for local storage (MinIO images are no
longer published); Node 24.15 or later (24.13 is installed here); ESLint 10 once
`eslint-config-next` supports it (it also clears the remaining moderate `pnpm audit` advisory).

## Copyright and licence

This is proprietary software. It is **not** open source and no licence is granted to use, copy,
modify or distribute it. See [COPYRIGHT.md](COPYRIGHT.md) and [LICENSE.md](LICENSE.md).

© 2026 Jatan Rajbhar. All rights reserved.
