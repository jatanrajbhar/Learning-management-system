# End-to-end, accessibility and performance checks

Runs against **production builds** of the API and the three apps, on their own ports, database,
Redis database and storage bucket, so it never touches your development data or `pnpm dev`.

| Piece              | Port / name                                            |
| ------------------ | ------------------------------------------------------ |
| API                | 4100                                                   |
| SITE, LEARN, ADMIN | 3100, 3101, 3102 (built into `.next-e2e`, not `.next`) |
| Database           | `codeforge_e2e` (same Postgres as development)               |
| Redis              | database 7                                             |
| Storage bucket     | `codeforge-e2e` (created automatically)                      |
| Email              | Mailpit (http://localhost:8030), read by the tests     |

The browser is your installed Microsoft Edge, so nothing is downloaded. On a CI machine without
Edge: `pnpm --filter @codeforge/e2e exec playwright install chromium` and set `E2E_BROWSER=chromium`.

## Running

Start the infrastructure first (`docker compose up -d`), then from the repository root:

```bash
pnpm --filter @codeforge/e2e build:apps   # once, and after code changes (about 5 minutes)
pnpm --filter @codeforge/e2e e2e         # everything: journey + accessibility (about 3 minutes)
pnpm --filter @codeforge/e2e e2e:journey # register → pay → watch → quiz → certificate
pnpm --filter @codeforge/e2e e2e:a11y    # axe WCAG 2.1 AA on 27 pages at 375 and 1280 px
```

Each `test` run first resets `codeforge_e2e`: migrations, the demo seed (which empties every table),
and a one-lecture test course whose lecture lasts 20 seconds. **This erases `codeforge_e2e`**; never
point `E2E_POSTGRES_URL` at another database.

Failures leave a screenshot, a trace (`pnpm exec playwright show-trace …`) and an HTML report in
`playwright-report/`.

## Lighthouse (SITE)

```bash
pnpm --filter @codeforge/e2e serve site     # API + SITE on 4100 / 3100; Ctrl+C to stop
pnpm --filter @codeforge/e2e lighthouse     # in another terminal; target: every category ≥ 90
```

Scores for each page, on phone and desktop settings, are printed as a table; full reports are
saved in `e2e/.lighthouse/`. Headless Edge occasionally records a trace Lighthouse cannot read
(`NO_NAVSTART`); the script retries, and reports any page it still could not measure.

## What the journey checks

1. Register with a new email address; the registration form, Turnstile (skipped locally) and
   terms acceptance.
2. Confirm the email from the message in Mailpit.
3. Check out with the local payment simulator, which sends the same signed webhook Razorpay would;
   access is granted and the invoice email arrives.
4. Watch the lecture at 1.5× through the player; the server's completion rule decides.
5. Pass the test: three questions drawn at random, answered one at a time.
6. Confirm the name, receive the certificate (PDF and email) and verify it on the public site.

Every page runs under the production Content-Security-Policy; any CSP violation or page error
fails the test.

## Copyright

Part of Webwright Academy, proprietary software. See [COPYRIGHT.md](../COPYRIGHT.md).

© 2026 Jatan Rajbhar. All rights reserved.
