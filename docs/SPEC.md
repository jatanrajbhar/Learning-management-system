# Webwright Academy — Functional Specification

## 0. Overview
Three websites on three separate hosts plus one shared API service:
1. SITE  (apps/site)  — public marketing, pricing, enquiries, FAQ, legal, certificate verification.
2. LEARN (apps/learn) — student accounts, courses, recorded video, live classes, quizzes, certificates,
   leaderboard, referrals.
3. ADMIN (apps/admin) — manages everything above, with analytics.
API (services/api) — single backend for all three; deployable on the LEARN host or its own server.

Cross-site flow: SITE pricing → "Enroll" → LEARN register/login → checkout (course + coupon carried in URL)
→ Razorpay → webhook confirms → access granted → GST invoice emailed.

## 1. SITE — Public Landing Website

Pages:
- Home: positioning, who it is for (aspiring developers, career switchers, CS students, bootcamp graduates),
  what they will be able to do after the course, curriculum overview, faculty, format (live + recorded),
  how the course works (watch → test → progress → certificate), pricing teaser, FAQ teaser, enquiry form.
- Course / Sessions: chapter-wise curriculum pulled from the API (titles only). Placeholder curriculum:
  Web fundamentals (HTML/CSS); JavaScript essentials; The DOM and browser APIs;
  React fundamentals; State management; TypeScript in practice; Node.js and Express;
  Databases and SQL; REST APIs and authentication; Testing and debugging;
  Performance and accessibility; Deployment and DevOps basics (Docker, CI, hosting).
- Faculty / About.
- Pricing: course cards fetched from API. "Have a coupon?" field validates live through the API.
  Admin-flagged "public" offers appear as a discreet banner. Show the price breakup clearly.
- FAQ: categories + accordion, content managed from ADMIN (CMS), served with ISR.
- Contact / Ask a Question: name, email, phone, profession (select), subject, message,
  consent checkbox, Turnstile. Submits to API → appears in ADMIN Enquiries inbox →
  sends an automatic acknowledgement email.
- Verify Certificate: enter or scan a certificate ID → shows holder name, course and date, or "not found / revoked".
- Legal pages (content editable in ADMIN with version history and a "last updated" date).
  Draft each, marked "DRAFT — to be reviewed by legal counsel before publishing":
  Terms of Use; Privacy Policy (Digital Personal Data Protection Act 2023 and DPDP Rules 2025;
  IT Act 2000); Refund & Cancellation Policy; Shipping & Delivery Policy (digital delivery,
  required by Razorpay); Disclaimer (educational content only, not professional advice;
  technology stated as on the recording date; no guarantee of outcomes); Cookie Policy;
  Grievance Redressal (Grievance Officer contact and timelines); Intellectual Property &
  Anti-Piracy / Acceptable Use (no recording, no sharing, one user per account, termination
  without refund for breach); Referral Programme Terms; Coupon & Offer Terms;
  Live Class & Chat Community Guidelines; Certificate Policy (not an accredited qualification).
- Footer: legal links, contact, grievance officer, GSTIN placeholder, social links.
- Cookie consent banner (essential vs analytics). Privacy-friendly analytics (Umami or Plausible).
- SEO: metadata, Open Graph, sitemap, robots, Course and FAQ structured data.

## 2. LEARN — Student Platform

### 2.1 Authentication
- Register: full name (as it should appear on the certificate), email, mobile, password, state
  (needed for GST place of supply), profession, optional referral code, consent to Terms and Privacy Policy.
- Email verification link before first purchase.
- Login with a "Remember me" option: checked = 30-day persistent session; unchecked = browser-session
  cookie with a 12-hour idle timeout.
- Forgot password: email → single-use token (stored hashed, 30-minute expiry) → set new password
  page → all other sessions revoked → confirmation email. Same response whether or not the email
  exists (no account enumeration).
- Passwords hashed with argon2id. Login and reset are rate limited (Redis).
- Server-side sessions in Redis, httpOnly Secure SameSite cookies.
- Device limit to stop account sharing: max N active sessions per student (admin setting, default 1);
  a new login signs out the oldest session and notifies the student by email.

### 2.2 Access control (subscription gating)
- Entitlement table: user, course, validFrom, validUntil, source (payment / admin grant / 100% coupon).
- Without an active entitlement, a logged-in student sees only the course outline (titles, durations),
  with locked states and a "Subscribe" call to action. No video, PDF or quiz is reachable.
- Every content endpoint checks entitlement on the server. Video playback tokens (VdoCipher OTP)
  and PDF streams are issued only to entitled users and expire quickly.

### 2.3 Course structure
Course → Chapters (ordered) → Sub-chapters (ordered). Each sub-chapter has: one video,
optional study PDFs, and one quiz.

### 2.4 Video protection
- Recorded videos hosted on VdoCipher (DRM, no download, encrypted streaming).
  Wrap the provider behind a VideoProvider interface so it can be switched later (e.g. Mux with DRM).
- Dynamic moving watermark: student name + masked mobile + timestamp, low opacity, changes position.
- Disable right-click and context menus on the player and PDF viewer; no download controls.
- PDFs: rendered in an in-app pdf.js viewer, streamed through the API (never public URLs), and stamped
  on every page with the student's name, email and date. No download button.
- Note in code comments and README: screen capture cannot be prevented on every device;
  DRM + watermark + Terms are the layered control.

### 2.5 No-skip rule (sequential progress)
- The player blocks seeking forward beyond the furthest point already watched; rewinding is allowed.
- Maximum playback speed is an admin setting (default 1.5x).
- The player sends a heartbeat to the API every 10 seconds with its position. The server tracks
  watched segments and real elapsed time.
- A video counts as complete only when the server confirms ≥ 98% of its duration watched AND the
  real elapsed time is plausible (≥ duration ÷ max speed × 0.9). This defeats faked heartbeats.
- Optional admin setting: pause the video when the browser tab is hidden.
- Resume from the last position.
- Unlock rule: sub-chapter N+1 unlocks only when sub-chapter N's video is complete AND its quiz is passed.
  The first sub-chapter of chapter K+1 unlocks only when chapter K is fully complete.

### 2.6 Quiz after each video
- Admin creates a pool of exactly 6 single-correct MCQs per sub-chapter (4 options each,
  optional explanation). A quiz cannot be published with fewer than 6 questions.
- The quiz opens only after the video is complete.
- On each attempt, the SERVER randomly picks 3 of the 6 questions, shuffles their options, and
  records the attempt with those question IDs. The browser never receives the correct answers in advance.
- Each answer is submitted individually. The server responds with correct/incorrect; if incorrect,
  it reveals the correct option and the explanation. The answer is then locked.
- Pass mark: at least 2 correct out of 3. With fewer than 2, the next sub-chapter stays locked and
  the student must retake (a fresh random 3).
- Admin setting: after N consecutive failures (default 3), the student must rewatch the video before retaking.
- All attempts are stored for the admin to review.

### 2.7 Leaderboard
- Scope: per course. Tabs: All time and This month.
- Points: for each sub-chapter quiz, the number of correct answers on the student's FIRST attempt
  only (0–3). Retakes unlock progress but never add points.
- Ranking order:
  1) total points (higher first);
  2) accuracy = points ÷ (3 × first attempts taken) (higher first);
  3) sub-chapters completed (more first);
  4) earliest time the current points total was reached (earlier first).
- Display: rank, display name (first name + last initial by default; student may choose a
  nickname in settings for privacy), points, accuracy. Top 50 shown, and the student's own rank is
  always shown even if outside the top 50.
- PostgreSQL is the source of truth. Redis sorted sets cache the rankings, updated on each first
  attempt, with a nightly rebuild job. Admin and test accounts are excluded; admin can exclude a student.
- Unit tests must cover every tie-break.

### 2.8 Live classes
- Live classes are scheduled by admin; students see upcoming classes, a countdown and an
  "Add to calendar" (.ics) option. Email reminders 24 hours and 15 minutes before.
- Video via LiveKit: faculty publishes (camera / screen share) from ADMIN; students can only watch and listen.
- Only entitled students can join (token issued by the API).
- The moving watermark is overlaid on the live player too.
- Recording via LiveKit Egress; after the class the recording can be uploaded to VdoCipher and attached
  as a sub-chapter from ADMIN.

### 2.9 Live chat
- Real-time chat beside the live player using Socket.IO with the Redis adapter.
  Everyone in the session sees all messages. Messages are stored in PostgreSQL.
- Faculty/admin messages carry a badge. Messages from admin can be pinned.
- Moderation (ADMIN, enforced on the server): mute a student for this session or permanently, unmute,
  delete a message, slow mode (one message per X seconds), lock chat, remove a student from the session.
- A muted student sees "You have been muted by the moderator" and the input is disabled.
- Rate limit: 1 message per 3 seconds per student; max 500 characters; basic profanity filter.

### 2.10 Certificates
- Issued automatically when every sub-chapter of the course is complete and passed.
- Before the first certificate, the student confirms the spelling of their name once; it is then locked
  (admin can correct it).
- PDF contains: student name, course title, completion date, certificate number
  (CFA-YYYY-000001 format), authorised signature image and seal (uploaded in ADMIN), and a QR code
  linking to SITE /verify/{id}.
- Stored in S3; downloadable from the dashboard; emailed to the student. Admin can revoke or reissue.

### 2.11 Referrals
- Each student gets a unique referral code and a shareable link (learn…/register?ref=CODE).
- Attribution is stored: referrer, referee, date, status (registered → subscribed).
- Reward rules are NOT decided yet: build a configurable ReferralReward model (disabled by default)
  so rewards (discount coupon, cashback credit, free extension) can be switched on from ADMIN later.
- Guards: no self-referral; one referrer per user; flag referees with the same phone/device as the referrer.
- Student page: their code, link, number of referrals and status.

### 2.12 Student dashboard
Continue watching, course progress (% and chapter map), upcoming live classes, recent quiz scores,
leaderboard snapshot, certificates, invoices, referral card, announcements, profile and security
(change password, active sessions with "sign out everywhere").

### 2.13 Checkout and GST invoice
- Course selected (from SITE or LEARN) → coupon field → price breakup → Razorpay.
- Payment confirmed only by verified Razorpay webhook (signature check, idempotent).
- GST invoice PDF generated and emailed. Supplier details come from ADMIN settings (legal name, GSTIN,
  address, state). SAC code and tax rate are admin settings (defaults: SAC 999293, 18%).
  CGST + SGST if the student's state equals the supplier's state, otherwise IGST.
  Optional buyer GSTIN for B2B. Invoice numbers in a consecutive series per financial year.
  A coupon discount reduces the taxable value and is shown on the invoice. Prices can be configured as
  GST-inclusive or exclusive. All tax maths has unit tests. Mark as "to be reviewed by the firm's GST professional".

## 3. ADMIN — Admin Panel

Security: separate host; admin accounts only (no public signup); mandatory TOTP 2FA;
roles: Super Admin, Faculty, Support (role-based permissions); optional IP allow-list;
full audit log of every admin action.

Sections:
- Dashboard: revenue (today / month), active subscribers, new registrations, completion rate,
  upcoming live classes, live viewers now, recent enquiries, charts over time.
- Students: search/filter/export CSV. Student profile: details, entitlements, payments, invoices,
  progress per sub-chapter, watch time, quiz attempts (every answer), certificates, referrals,
  active sessions and login history. Actions: grant/extend/revoke access, sign out all sessions,
  reset progress for a sub-chapter, block/unblock, correct certificate name.
- Courses: create courses, chapters and sub-chapters; drag-and-drop ordering; attach a VdoCipher video ID
  (or upload); upload PDFs; publish/unpublish; per-course pricing and validity period.
- Quiz builder: per sub-chapter, exactly 6 MCQs with 4 options, correct answer and explanation; preview.
- Quiz analytics: pass rate per sub-chapter, hardest questions (highest wrong %).
- Live classes: schedule, edit, cancel; "Go Live" studio (camera, mic, screen share, start/stop recording);
  moderation panel (mute, delete, pin, slow mode, lock chat, remove); after the class: attendance
  report (who joined, minutes watched), unique viewers, peak concurrent viewers, average watch time,
  chat transcript export, attach recording as a sub-chapter.
- Coupons: code, percent or flat, value, applicable courses, valid from/to, total usage limit,
  per-user limit, minimum amount, first-purchase-only, "show on pricing page" flag, active toggle;
  usage report.
- Referrals: all referral links and conversions; reward rules (inactive until configured).
- Payments & invoices: list, filter, export, resend invoice, record refunds (credit note).
- Enquiries inbox (from SITE form): status (New / Replied / Closed), assign to a team member,
  internal notes, reply by email from the panel.
- Content CMS: FAQs (categories, ordering), legal pages (versioned), announcements to students,
  homepage sections where practical.
- Certificates: list, revoke, reissue; edit signature, seal and template fields.
- Leaderboard: view, exclude a student, trigger a rebuild.
- Settings: company and GST details, SAC and rate, quiz rules (failures before rewatch),
  playback rules (max speed, pause on hidden tab), device limit, email templates, branding.
- Admin users & roles; audit log viewer.

## 4. Cross-cutting requirements
- Security: OWASP top 10; CSRF protection; strict CSP and security headers; rate limiting on every
  public endpoint; webhook signature verification; idempotent payment handling; input validation everywhere.
- DPDP compliance: consent captured with a timestamp and version of the policy; "download my data"
  and "delete my account" requests from the profile, routed to the ADMIN queue; minimal data collection.
- Email: transactional templates (welcome, verify, reset, payment receipt + invoice, live class reminder,
  certificate issued, new-device login). Mailpit locally.
- Background jobs (BullMQ): emails, certificate PDFs, invoice PDFs, leaderboard rebuild,
  recording processing, reminders.
- Observability: structured logs, health endpoints, Sentry hooks.
- Backups: daily PostgreSQL dump script.

## 5. Local development (Docker)
docker-compose with: postgres, redis, minio, mailpit, and the api service. The three Next.js apps run
with `pnpm dev` (ports 3000 site, 3001 learn, 3002 admin, api 4000).
LiveKit runs natively in dev mode (`livekit-server --dev`) on macOS/Windows because Docker Desktop
handles WebRTC UDP poorly; on Linux it may run in compose.
Provide .env.example for every app, a seed script (admin user, one demo course with 2 chapters × 3
sub-chapters, 6 questions each, demo students with quiz history for the leaderboard, sample coupons).

## 6. Deployment (document in README)
- SITE → Vercel (or any Node host).
- LEARN → its own host (Docker).
- ADMIN → its own host (Docker), access restricted.
- API + workers + Redis → Docker on the LEARN host or a separate server; PostgreSQL managed (e.g. AWS RDS, Mumbai).
- LiveKit → LiveKit Cloud, or self-hosted on a Linux VM with UDP ports open.
- Cookies scoped per subdomain; CORS allow-list of the three domains only.
- Production Dockerfiles (multi-stage) for api, learn and admin.