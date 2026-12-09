# Deploying Webwright Academy: Vercel, Supabase and Railway

This guide puts the project online using managed services, with no server of your own to run.
(The single-server Docker setup in the README, "Deployment", still works as an alternative.)

| Part                              | Runs on                       | Why there                                                       |
| --------------------------------- | ----------------------------- | --------------------------------------------------------------- |
| SITE, LEARN, ADMIN (Next.js)      | **Vercel**, three projects    | Built for Next.js: previews, CDN, zero configuration            |
| Database (PostgreSQL)             | **Supabase**                  | Managed Postgres with backups and a dashboard                   |
| File storage (PDFs, invoices…)    | **Supabase Storage** (S3 API) | Same account as the database; the API already speaks S3         |
| API (NestJS) and background jobs  | **Railway**                   | A long-running server, which Vercel cannot host (see below)     |
| Redis (queues, rate limits, chat) | **Railway** Redis             | Next to the API, on Railway's private network                   |

## Why the API is not on Vercel

Vercel runs code as short-lived functions that start per request and stop soon after. The API
needs a process that keeps running:

- **BullMQ workers** send email, issue certificates, send live-class reminders and rebuild the
  leaderboard in the background, waiting on Redis all the time;
- **live chat** keeps a WebSocket (Socket.IO) open for every student in a class;
- **PDF invoices and certificates** are generated in the process, with bundled fonts.

None of that works on serverless functions, so the API runs on Railway as the Docker image in
`services/api/Dockerfile`, unchanged. Render or Fly.io would work the same way if you prefer them.

## Recommended: a custom domain

Buy a domain (for example `webwrightacademy.com`) and use four hosts:

| Host                         | Points to        |
| ---------------------------- | ---------------- |
| `webwrightacademy.com`       | Vercel (SITE)    |
| `learn.webwrightacademy.com` | Vercel (LEARN)   |
| `admin.webwrightacademy.com` | Vercel (ADMIN)   |
| `api.webwrightacademy.com`   | Railway (API)    |

Everything also works on the free `*.vercel.app` and `*.up.railway.app` addresses, because
LEARN and ADMIN reach the API through their own `/api` proxy and sign-in cookies stay on their own
host. Use a real domain for launch anyway: email deliverability, payments (Razorpay checks the
domain), Turnstile and student trust all depend on it.

Below, replace `example.com` with your domain.

## Accounts you need

| Service              | For                                     | Required in production |
| -------------------- | --------------------------------------- | ---------------------- |
| GitHub               | The code; Vercel and Railway deploy it  | Yes                    |
| Vercel               | The three websites                      | Yes                    |
| Supabase             | Database and file storage               | Yes                    |
| Railway              | API and Redis                           | Yes                    |
| Email provider       | Resend, ZeptoMail or Amazon SES         | Yes                    |
| Cloudflare Turnstile | Bot protection on public forms          | Yes                    |
| Razorpay (live keys) | Payments                                | Yes                    |
| VdoCipher            | DRM video                               | Yes                    |
| LiveKit Cloud        | Live classes                            | Yes                    |

The API **refuses to start** with `NODE_ENV=production` unless email, Turnstile, Razorpay live
keys, VdoCipher and LiveKit are all configured, and two-factor for staff is on. This is deliberate:
it stops a half-configured site from taking real payments or leaking videos.

### Demo deployment without those accounts

For a demo or portfolio deployment, set **`DEMO_MODE=true`** on the API. It then starts without
email, Turnstile, VdoCipher, LiveKit or Razorpay:

| Feature     | In demo mode                                                                     |
| ----------- | -------------------------------------------------------------------------------- |
| Email       | Not sent (sign-up confirmations, receipts and resets do not arrive)              |
| Payments    | A "Simulate payment" button replaces Razorpay; no money moves, access is granted |
| Video       | Development player without DRM (a silent timer when no file is uploaded)         |
| Live        | Works only if the LiveKit variables are set; otherwise "not set up yet"          |
| Bot check   | Off                                                                              |

Two variables from those services are still required in demo mode:

- `EMAIL_FROM`: any sender, for example `Webwright Academy <no-reply@example.com>`.
- `RAZORPAY_WEBHOOK_SECRET`: a random string of at least 16 characters, generated as for
  `SESSION_SECRET`. The simulated payment signs its confirmation with it.

Staff two-factor and HTTPS-only origins stay required. **Never use demo mode for real students or
real money**: remove `DEMO_MODE` and add the real accounts before launch.

## Regions

Put the **database and the API in the same region**: every page makes several database queries,
and each crossing between regions adds delay. Railway's nearest region to India is Southeast Asia
(Singapore), so:

- Supabase: **Southeast Asia (Singapore)**, `ap-southeast-1`
- Railway: **Southeast Asia**
- Vercel: Project Settings → Functions → Region **Singapore (sin1)**, near the API

If data must stay in India, choose Supabase **Mumbai** and host the API in Mumbai too (Fly.io or
an AWS/GCP server). Do not split them across regions.

---

## Step 1. Supabase: database and storage

1. **Create a project** at supabase.com in the region above. Save the database password in a
   password manager. Use the Pro plan for production: free projects are paused when inactive.

2. **Connection string.** Project → Connect → **Session pooler** (not "Direct connection", which
   needs IPv6, and not "Transaction pooler"). It looks like:

   ```
   postgresql://postgres.<project-ref>:<password>@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres
   ```

   You will use it twice:
   - for **migrations** (GitHub): add `?sslmode=require` at the end;
   - for the **API** (Railway): use it **without** `sslmode`, together with the certificate below.

3. **Certificate.** Project Settings → Database → SSL Configuration → **Download certificate**.
   Open the `.crt` file in a text editor and keep its full contents (from
   `-----BEGIN CERTIFICATE-----` to `-----END CERTIFICATE-----`) for `DATABASE_CA_CERT`. With it,
   the API checks that it is really talking to your Supabase database.

4. **Storage bucket.** Storage → New bucket → name `webwright-private`, **Public: off**. All files
   (PDF notes, invoices, certificates, recordings) are private; the API hands out short-lived links.

5. **Storage keys.** Project Settings → Storage → **S3 Connection**: note the **Endpoint** and
   **Region**, then **New access key** and save the access key ID and secret.

## Step 2. Create the tables and the first admin

### Migrations (GitHub Actions)

The workflow `.github/workflows/db-migrate.yml` applies migrations to Supabase.

1. GitHub repository → Settings → Environments → **New environment** `production`.
2. In it, add the secret **`DATABASE_URL`**: the session pooler URL **with** `?sslmode=require`.
3. Actions → **Database migrations** → **Run workflow**. It creates every table.

From then on it runs by itself whenever a new migration is pushed to `main`.

### First Super Admin (once, from your computer)

```bash
# PowerShell: set each variable with $env:NAME = "value" instead of export
export DATABASE_URL='<session pooler URL>?sslmode=no-verify'
export BOOTSTRAP_ADMIN_EMAIL='you@example.com'
export BOOTSTRAP_ADMIN_NAME='Jatan Rajbhar'
export BOOTSTRAP_ADMIN_PASSWORD='<a long, unique password>'
pnpm install
pnpm --filter @codeforge/db db:bootstrap
```

This adds the roles, the first Super Admin, default settings and draft legal pages. It never changes
existing data, so running it again is harmless. You set up two-factor at your first sign-in to ADMIN.

**Never run `pnpm db:seed` against production.** It loads demo students and refuses to run
with `NODE_ENV=production`.

## Step 3. Railway: the API and Redis

1. railway.com → **New Project** → **Deploy from GitHub repo** → this repository.
2. Service → Settings:
   - **Root Directory**: leave empty (the build needs the whole repository);
   - **Variables**: add `RAILWAY_DOCKERFILE_PATH` = `services/api/Dockerfile`. Without it Railway
     builds with Railpack, which compiles the API without the shared packages and fails with
     "Cannot find module '@codeforge/validation'". (The root `railway.json` says the same, but
     Railway has deprecated Config-as-code and may not read it for a new service, so set the
     variable anyway.)
   - **Deploy → Custom Start Command**: `node dist/main.js`. Railway may pre-fill
     `pnpm --filter @codeforge/api start`, which fails with "The executable `pnpm` could not be
     found" because the runtime image has no pnpm.
   - **Deploy → Healthcheck Path**: `/health`.
   - Region: **Southeast Asia**.
   - If Railway also created services for `@codeforge/site`, `learn` and `admin`, delete them:
     those apps run on Vercel.
3. In the project: **New** → **Database** → **Redis**.
4. API service → **Variables**: add the variables in the table below.
5. API service → Settings → Networking → **Generate Domain**, or **Custom Domain**
   `api.example.com` and add the CNAME record Railway shows at your DNS provider.

Generate the two secrets on your computer:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   # SESSION_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"      # ENCRYPTION_KEY
```

Keep a copy of `ENCRYPTION_KEY` in a password manager. It decrypts the staff two-factor secrets;
if it is lost, every staff member has to set up two-factor again.

### API variables (Railway)

| Variable                     | Value                                                                       |
| ---------------------------- | --------------------------------------------------------------------------- |
| `NODE_ENV`                   | `production`                                                                |
| `DATABASE_URL`               | Session pooler URL, **without** `?sslmode=…`                                |
| `DATABASE_CA_CERT`           | Contents of the Supabase certificate (step 1.3); multi-line is fine         |
| `REDIS_URL`                  | `${{Redis.REDIS_URL}}`. Railway fills it in from the Redis service          |
| `API_PUBLIC_URL`             | `https://api.example.com`                                                   |
| `SITE_URL`                   | `https://example.com`                                                       |
| `LEARN_URL`                  | `https://learn.example.com`                                                 |
| `ADMIN_URL`                  | `https://admin.example.com`                                                 |
| `CORS_ORIGINS`               | `https://example.com,https://learn.example.com,https://admin.example.com`   |
| `TRUST_PROXY_HOPS`           | `2` (Vercel, then Railway's edge; see "Checks" below)                       |
| `SESSION_SECRET`             | Generated above                                                             |
| `ENCRYPTION_KEY`             | Generated above                                                             |
| `S3_ENDPOINT`                | Supabase S3 endpoint, e.g. `https://<ref>.storage.supabase.co/storage/v1/s3`|
| `S3_REGION`                  | Supabase S3 region, e.g. `ap-southeast-1`                                   |
| `S3_ACCESS_KEY`              | Supabase S3 access key ID                                                   |
| `S3_SECRET_KEY`              | Supabase S3 secret                                                          |
| `S3_BUCKET_PRIVATE`          | `webwright-private`                                                         |
| `S3_FORCE_PATH_STYLE`        | `true`                                                                      |
| `EMAIL_PROVIDER`             | `resend`, `zeptomail` or `ses`                                              |
| `EMAIL_FROM`                 | `Webwright Academy <no-reply@example.com>`                                  |
| `SMTP_PASSWORD`              | The provider's SMTP key (Resend API key, ZeptoMail token, SES password)     |
| `SMTP_USER`                  | SES only: the SMTP user name                                                |
| `EMAIL_DELIVERY`             | `queue`                                                                     |
| `TURNSTILE_SECRET_KEY`       | From Cloudflare Turnstile                                                   |
| `ADMIN_REQUIRE_TOTP`         | `true`                                                                      |
| `VIDEO_PROVIDER`             | `vdocipher`                                                                 |
| `VDOCIPHER_API_SECRET`       | From VdoCipher                                                              |
| `PAYMENT_PROVIDER`           | `razorpay`                                                                  |
| `RAZORPAY_KEY_ID`            | Live key ID (`rzp_live_…`)                                                  |
| `RAZORPAY_KEY_SECRET`        | Live key secret                                                             |
| `RAZORPAY_WEBHOOK_SECRET`    | The secret you set on the Razorpay webhook (step 6)                         |
| `LIVEKIT_URL`                | `https://<project>.livekit.cloud`                                           |
| `LIVEKIT_PUBLIC_URL`         | `wss://<project>.livekit.cloud`                                             |
| `LIVEKIT_API_KEY`            | From LiveKit Cloud                                                          |
| `LIVEKIT_API_SECRET`         | From LiveKit Cloud                                                          |
| `LIVEKIT_EGRESS_S3_ENDPOINT` | Same as `S3_ENDPOINT` (where LiveKit uploads class recordings)              |

Railway sets `PORT` itself and the API listens on it; do not set `API_PORT`.

When the deploy is green, `https://api.example.com/health` shows `"status":"ok"` with the
database and Redis checks.

## Step 4. Vercel: the three websites

Create **three projects** from the same repository: Vercel → Add New → Project → import the repo,
three times. For each one:

| Setting                              | SITE         | LEARN         | ADMIN         |
| ------------------------------------ | ------------ | ------------- | ------------- |
| Root Directory                       | `apps/site`  | `apps/learn`  | `apps/admin`  |
| Framework                            | Next.js (detected)                           |||
| Include files outside Root Directory | On (default; the apps use shared packages)   |||
| Functions region                     | Singapore (sin1)                             |||

Build settings come from each app's `vercel.json`: Turborepo builds the app with the shared
packages it needs, and `turbo-ignore` skips a build when a push did not touch that app.

### Website variables (Vercel)

Set these for **Production** (and Preview if you use preview deployments). Variables starting with
`NEXT_PUBLIC_` and `API_INTERNAL_URL` are read **at build time**: redeploy after changing them.

| Variable                         | SITE | LEARN | ADMIN | Value                                  |
| -------------------------------- | :--: | :---: | :---: | -------------------------------------- |
| `ENABLE_EXPERIMENTAL_COREPACK`   |  ✓   |   ✓   |   ✓   | `1`: use the pnpm version the repo pins |
| `API_INTERNAL_URL`               |  ✓   |   ✓   |   ✓   | `https://api.example.com`              |
| `NEXT_PUBLIC_API_URL`            |  ✓   |   ✓   |   ✓   | `https://api.example.com`              |
| `NEXT_PUBLIC_SITE_URL`           |  ✓   |   ✓   |   ✓   | `https://example.com`                  |
| `NEXT_PUBLIC_LEARN_URL`          |  ✓   |   ✓   |   ✓   | `https://learn.example.com`            |
| `NEXT_PUBLIC_ADMIN_URL`          |  ✓   |   ✓   |   ✓   | `https://admin.example.com`            |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` |  ✓   |   ✓   |       | Turnstile **site** key                 |
| `LIVEKIT_PUBLIC_URL`             |      |   ✓   |   ✓   | `wss://<project>.livekit.cloud`        |
| `NEXT_PUBLIC_UMAMI_SCRIPT_URL`   |  ✓   |       |       | Optional analytics                     |
| `NEXT_PUBLIC_UMAMI_WEBSITE_ID`   |  ✓   |       |       | Optional analytics                     |
| `NEXT_PUBLIC_SOCIAL_LINKEDIN`    |  ✓   |       |       | Optional                               |
| `NEXT_PUBLIC_SOCIAL_YOUTUBE`     |  ✓   |       |       | Optional                               |

Then each project → Settings → Domains: add `example.com` (and `www.example.com`, redirecting to
it), `learn.example.com` and `admin.example.com`, and create the DNS records Vercel shows.

## Step 5. Order of the first launch

1. Supabase project, bucket and keys (step 1)
2. Migrations, then the first Super Admin (step 2)
3. Railway: API and Redis, with its domain (step 3), until `/health` is ok
4. Vercel: the three projects with their domains (step 4)
5. Webhooks (step 6), then the checks below

## Step 6. Webhooks

| Service  | URL                                          | Events                                                                       |
| -------- | -------------------------------------------- | ---------------------------------------------------------------------------- |
| Razorpay | `https://api.example.com/v1/webhooks/razorpay` | `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed` |
| LiveKit  | `https://api.example.com/v1/webhooks/livekit`  | All room and egress events                                                   |

Also in LiveKit Cloud, set Egress to upload into the Supabase bucket, using the same S3 endpoint,
region and keys.

## Checks after each deployment

- `https://api.example.com/health` → `"status":"ok"`.
- Sign in to ADMIN with the Super Admin and set up two-factor. Under **Settings**, fill in the
  company details (they start as placeholders and appear on invoices), then review and publish the
  legal pages.
- Register a student on LEARN and check that the confirmation email arrives.
- **Client IP.** Rate limits and the audit log use the visitor's IP. Sign in to LEARN as a student, then open ADMIN →
  Students → that student → **Sign-ins and activity** (staff sign-ins are in **Audit log**). It should show **your own public
  IP**, not a Vercel or Railway address. If it shows a provider address, change
  `TRUST_PROXY_HOPS` on Railway (try `1` or `3`) until it shows yours.
- Open a lecture and a PDF, and make a test purchase with a small price.

## Everyday updates

- Push to `main`. Vercel rebuilds whichever apps changed; Railway rebuilds the API when its files
  changed; new migrations apply through GitHub Actions.
- Pull requests get Vercel preview links for the websites. Previews use the production API unless
  you give the Preview environment other values. Do not test payments against production from a
  preview.

## Backups

Supabase takes daily backups (Pro plan); point-in-time recovery is an add-on. Files in Storage are
not in those backups, so if recordings and invoices matter, copy the bucket on a schedule (for
example with `rclone` and the same S3 keys).
