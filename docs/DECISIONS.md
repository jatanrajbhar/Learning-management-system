# Plan decisions

Agreed before Phase 1 and followed since. Each later phase must respect them; change one only by
agreement, and update this file when you do.

## Questions answered

| # | Question | Answer |
| --- | --- | --- |
| Q1 | Are course prices GST-inclusive or exclusive by default? (The spec allows both.) | **Inclusive.** The listed price is the final price, and the system works out the tax from it. To keep the total exactly at the listed price, CGST and SGST are each rounded to the nearest paisa and the taxable value takes up any difference. |
| Q2 | Refund terms. The Refund page needs real numbers. | 7 days from purchase, provided no more than 10% of the course has been watched. No refund after a breach of the Terms. Draft for counsel. |
| Q3 | Local development without a VdoCipher account. | Add a **development-only provider** that plays an MP4 from MinIO, with no DRM, behind the same interface. In production the API refuses to start if this provider is selected. |
| Q4 | Analytics: Umami or Plausible? | **Self-hosted Umami** (free, data stays with you). One more Docker service, added in Phase 3. |

## Design decisions

| # | Topic | Decision |
| --- | --- | --- |
| D1 | Recordings attached as sub-chapters | The spec says every sub-chapter has a quiz and gates the next one. A recording added later would therefore block students who are already ahead. I'll add an `isRequired` flag to sub-chapters. Recordings are attached as **optional** (outside the unlock order and the certificate) until an admin adds 6 questions and marks them required. |
| D2 | Changing content after students have started | Unlocking is recalculated from the current structure. If a required sub-chapter is inserted at a point some students have already passed, the publish dialog shows how many students it affects. Certificates already issued are never revoked automatically. |
| D3 | Editing a quiz after students have attempted it | Questions that have been attempted can't be deleted, only archived. Changing the correct answer archives the question and creates a new one, so old attempts stay accurate. Publishing still needs exactly 6 active questions. |
| D4 | A 100% coupon | No Razorpay payment. The entitlement source is "coupon", and a ₹0 invoice showing the discount is issued so the series has no gaps. Marked for the GST professional to review. |
| D5 | Entitlement expiry | Progress is kept. Content access stops, but certificates and invoices stay downloadable. |
| D6 | Leaderboard edge cases | Students with no first attempts don't appear. The monthly view counts only first attempts made that calendar month (IST), and tie-break 4 is measured within that month. |
| D7 | "Remove a student" from a live session | The student is removed and blocked from rejoining **that class**. Banning them for longer is done through block/unblock in Admin. |
| D8 | PDF protection | pdf.js still sends the PDF bytes to the browser, so "no download" only hides the button. The real protection is the per-student stamp on every page. Stamping happens on each request with pdf-lib (study PDFs are small). |
| D9 | Cookies across three hosts | A session cookie set for api.* is not sent to Learn's own server, so Learn couldn't render pages with the student's session. Recommendation: **Learn and Admin forward their `/api/*` calls to the API from their own domain** (each app only relays requests; it still never touches the database). Each cookie then belongs to that app's own domain, which also makes CSRF protection simpler. Site calls the API directly, with CORS and Turnstile. |
| D10 | Heartbeat volume | Live heartbeats and watched segments are held in Redis and written to Postgres at checkpoints, not every 10 seconds per student. |
| D11 | Roles | The spec's three roles are built on a permission list, so roles such as Accounts or Moderator can be added later without code changes. |
| D12 | Profanity filter | A basic English list plus common Hindi transliterations, editable in Admin settings. |
| D13 | Housekeeping | `git init` at the start of Phase 1. Rename `docs/spec.md` to `SPEC.md` to match CLAUDE.md, because file names are case-sensitive on the Linux build hosts. |
| D14 | Account deletion (DPDP) | Approved by staff from the Data requests queue. Personal data is erased or anonymised; invoices, orders and refunds are kept for the GST retention period (72 months); **certificates stay valid and verifiable** (the academy's choice, Phase 10); consent records and the request itself are kept as proof. |
| D15 | Content-Security-Policy | LEARN and ADMIN: a fresh nonce on every response with `'strict-dynamic'`, so only Next.js's own scripts and what they load can run. SITE: pre-rendered pages cannot carry a per-request nonce, so its policy allows inline scripts but is otherwise strict (no other origins, no framing, no plugins). |
| D16 | SITE detail pages | Course and legal pages are rendered on their first visit and cached for five minutes, not at build time, so a Docker build never depends on the API and never caches a "not found" page during an outage. |
| D17 | Production email | Resend, Amazon SES and ZeptoMail are all used through authenticated SMTP over TLS; one adapter with a host preset per provider. |
