# Accessibility — WCAG 2.1 AA

Target (CLAUDE.md): WCAG 2.1 AA, visible focus, full keyboard use, labelled form fields, and
responsive layouts at 360, 768, 1280 and 1440 px.

## Automated audit

`pnpm --filter @codeforge/e2e e2e:a11y` runs axe-core (rules tagged wcag2a, wcag2aa, wcag21a, wcag21aa)
on production builds of 27 pages at 375 px and 1280 px:

- SITE: home, courses, a course, pricing, faculty, FAQ, contact, certificate verification, a legal page.
- LEARN signed out: sign in, register, forgot password. Signed in: dashboard, courses, a course,
  certificates, leaderboard, referrals, orders, account security, Your data.
- ADMIN: sign in, dashboard, students, quiz analytics, certificates, referrals, data requests, payments.

Phase 10 result: no violations on any page at either width, and no Content-Security-Policy errors.
Lighthouse's accessibility score is 100 on every SITE page, on both phone and desktop.

Fixed during the audit:

| Problem | WCAG | Fix |
| --- | --- | --- |
| A link inside a sentence was shown by colour alone (LEARN dashboard) | 1.4.1 | Links inside paragraphs are underlined everywhere (design system, `theme.css`) |
| Leaderboard and referrals tables scroll sideways on phones but could not be reached by keyboard | 2.1.1 | The scrolling area is a labelled, focusable region with a visible focus outline |
| No way past the ADMIN side menu (about 20 links) or the LEARN header | 2.4.1 | "Skip to content" links, as on SITE |

## Built into the components

- **Keyboard:** controls are native elements or Radix primitives (dialogs, selects, tabs,
  checkboxes), which provide keyboard operation, focus trapping in dialogs and focus return on
  close. The end-to-end journey drives register, checkout, the player and the quiz through their
  accessible names and roles, which catches unlabelled controls.
- **Focus:** every interactive element shows the brass/navy focus outline (`focus-visible`).
- **Forms:** every field has a visible label; errors are announced (`aria-invalid` plus
  `aria-describedby` pointing at the message), and server errors land on the right field.
- **Live content:** toasts, quiz feedback and player notices use status regions; the countdown
  to a live class and chat do not steal focus.
- **Motion:** only short opacity and transform transitions, switched off under
  `prefers-reduced-motion`.
- **Contrast:** colour tokens were chosen against the paper and admin backgrounds (ink 15:1,
  muted text 7:1, subtle text 5:1, input borders 3.4:1).

## Known limits

- The VdoCipher player is a third-party frame; its controls follow VdoCipher's own accessibility.
- PDFs shown in the protected viewer are images of pages; the original study PDFs should be
  produced with tagged text if screen-reader access to them is required.
- Charts on the ADMIN dashboard show each day's value on hover; for keyboard and screen-reader
  users every chart has a "Show as a table" view and a CSV export.
- **Still to do by a person:** a keyboard-only walk-through of every flow and a screen-reader
  pass (NVDA on Windows, VoiceOver on iPhone). Automated tools find roughly a third of real
  problems, so this should happen before launch.
