/**
 * First drafts of the legal pages (SPEC §1), written for India. Every page is shown with the
 * notice "DRAFT — to be reviewed by legal counsel before publishing" until a reviewed version is
 * published from ADMIN. Square-bracketed text ([Registered address] etc.) must be completed.
 *
 * Markdown subset: ## and ### headings, paragraphs, "-" and "1." lists, **bold**, [links](url).
 */

const ENTITY = 'Jatan Rajbhar';
const ADDRESS = '[Registered address]';
const CITY = '[City]';
const SUPPORT = 'support@webwrightacademy.com';
const GRIEVANCE = 'grievance@webwrightacademy.com';

export const LEGAL_DRAFTS: Record<string, { title: string; summary: string; body: string }> = {
  terms: {
    title: 'Terms of Use',
    summary: 'The agreement between you and the academy for using the website and courses.',
    body: `
## 1. Who we are

Webwright Academy is operated by ${ENTITY}, ${ADDRESS} ("we", "us"). These Terms of Use govern your use of webwrightacademy.com, learn.webwrightacademy.com and every course, live class and document we provide (together, the "Service").

By creating an account or buying a course you agree to these Terms, the [Privacy Policy](/legal/privacy), the [Refund and Cancellation Policy](/legal/refund) and the other policies linked below. You must be at least 18 years old to register.

## 2. Your account

- Give accurate details, including your full name as it should appear on your certificate and the state used for your GST invoice.
- An account is for one person. Do not share your password or let anyone else use your account.
- Your account can be signed in on a limited number of devices at once. Signing in on a new device may sign out an older session.
- You are responsible for activity on your account until you tell us it has been misused.

## 3. Courses and access

- Buying a course gives you a personal, non-transferable, non-exclusive licence to view it for the access period stated at the time of purchase.
- Sub-chapters open in order. Each one opens after you finish the previous video and pass its test.
- Languages, frameworks and tools change. We may update, re-record, reorder or withdraw lessons to keep the course accurate. We will not reduce the overall scope of a course you have paid for during your access period without offering a pro-rata refund.
- Live class dates and times may change. We will tell you of any change by email or on your dashboard.

## 4. Prices, payment and tax

- Prices are in Indian rupees. The pricing page states whether a price includes GST.
- Payments are processed by our payment gateway. We do not see or store your card or bank details.
- A tax invoice is issued for every purchase. If you give a valid GSTIN at checkout, the invoice is issued in that name.
- Coupons are governed by the [Coupon and Offer Terms](/legal/coupon-terms).

## 5. Refunds

Refunds are governed by the [Refund and Cancellation Policy](/legal/refund).

## 6. Acceptable use and intellectual property

All course material belongs to us or our licensors. Your use of it is governed by the [Intellectual Property, Anti-Piracy and Acceptable Use policy](/legal/acceptable-use). Recording, downloading, copying or sharing course material is prohibited.

## 7. Educational content only

The Service is educational. It is not professional, legal or career advice and does not create a consultancy or employment relationship. Please read the [Disclaimer](/legal/disclaimer).

## 8. Certificates

Certificates are issued under the [Certificate Policy](/legal/certificate-policy). A certificate records completion of a course; it is not a statutory or professional qualification.

## 9. Suspension and termination

We may suspend or end your access, without refund, if you breach these Terms or the Acceptable Use policy, including by sharing your account or recording course material. Where practical we will first tell you what we believe has happened and give you a chance to respond.

## 10. Limitation of liability

To the extent permitted by law:

- we are not liable for indirect or consequential loss, or for loss arising from reliance on course content in a particular matter;
- our total liability to you for any claim relating to the Service is limited to the fees you paid us in the 12 months before the claim arose.

Nothing in these Terms limits liability that cannot be limited under Indian law.

## 11. Changes to these Terms

We may change these Terms. The version and date at the top of this page show when they last changed. If a change materially affects your rights, we will tell you by email before it takes effect.

## 12. Governing law and disputes

These Terms are governed by the laws of India. Subject to your rights under the Consumer Protection Act, 2019, the courts at ${CITY} have exclusive jurisdiction.

## 13. Contact and grievances

Write to ${SUPPORT}. Complaints are handled under the [Grievance Redressal policy](/legal/grievance).
`,
  },

  privacy: {
    title: 'Privacy Policy',
    summary:
      'What personal data we collect, why, how long we keep it and your rights under the DPDP Act, 2023.',
    body: `
## 1. Who we are

${ENTITY}, ${ADDRESS}, operates Webwright Academy and is the Data Fiduciary for the personal data described here under the Digital Personal Data Protection Act, 2023 ("DPDP Act") and the Digital Personal Data Protection Rules, 2025. We also follow the Information Technology Act, 2000 and the rules made under it.

## 2. What we collect

- **Account details:** full name, email address, mobile number, state or union territory, profession, password (stored only as a one-way hash) and, if you were referred, the referral code you used.
- **Purchase details:** the course bought, amounts, coupon used, GSTIN if you give one, and payment references from our payment gateway. We do not receive your card or bank details.
- **Learning records:** sub-chapters watched, watch time, test answers and scores, certificates, and leaderboard position.
- **Live classes:** attendance times and the messages you post in class chat.
- **Technical data:** IP address, browser and device type, and the cookies described in the [Cookie Policy](/legal/cookies).
- **Enquiries:** what you tell us when you contact us.

## 3. Why we use it

- To create and secure your account, including detecting shared accounts and new-device sign-ins.
- To give you access to the courses you bought, record your progress and issue certificates.
- To take payment, issue GST invoices and keep the tax records the law requires.
- To answer enquiries and send service emails (receipts, password resets, class reminders).
- To deter piracy: your name and part of your mobile number are shown as a watermark on videos and PDFs you view.
- To send news about courses, only if you agreed to it. You can withdraw that consent at any time.

We process personal data on the basis of your consent, given when you register, or for the legitimate uses permitted by section 7 of the DPDP Act, such as complying with tax law.

## 4. Leaderboard

The course leaderboard shows your first name and the initial of your last name, or a nickname you choose, with your points. You can ask us to remove you from the leaderboard.

## 5. Who we share it with

We use the following kinds of service providers, which process data on our instructions: payment gateway, video hosting and DRM, live-class video, email delivery, cloud hosting, and bot protection on public forms. We share data with government authorities only when the law requires it. We do not sell personal data.

Some providers may process data outside India. We transfer data only to countries not restricted by the Central Government under section 16 of the DPDP Act.

## 6. How long we keep it

- Account and learning records: while your account is open, and for up to [3] years after it closes, so that certificates can still be verified.
- Invoices and payment records: for the period required under GST and income-tax law.
- Live-class chat: [2] years.
- Enquiries: [2] years after we close them.

When we no longer need data we delete it or make it anonymous.

## 7. Your rights

Under the DPDP Act you can:

- ask for a summary of the personal data we process and who we have shared it with;
- ask us to correct, complete or update your data;
- ask us to erase your data, unless we must keep it by law;
- withdraw consent (this does not affect processing already done);
- nominate a person to exercise your rights if you die or become incapacitated;
- have your grievance redressed.

Use "Download my data" or "Delete my account" in your profile, or write to ${GRIEVANCE}. We will respond within the time set by the DPDP Rules.

## 8. Children

The Service is for adults. We do not knowingly process personal data of anyone under 18. If you believe a child has registered, write to us and we will delete the account.

## 9. Security

We encrypt data in transit, store passwords as one-way hashes, restrict staff access by role with two-factor authentication, and log administrative actions. If a personal data breach occurs we will inform the Data Protection Board of India and affected users as the DPDP Rules require.

## 10. Grievances and complaints

Contact our Grievance Officer as set out in the [Grievance Redressal policy](/legal/grievance). If you are not satisfied with our response, you may complain to the Data Protection Board of India.

## 11. Changes

We will post any change here with a new date, and email you if the change is significant.
`,
  },

  refund: {
    title: 'Refund and Cancellation Policy',
    summary: 'When you can cancel a purchase and how refunds are paid.',
    body: `
## 1. Cancelling within 7 days

You can cancel a course purchase within **7 days** of payment and receive a full refund if you have watched no more than **10%** of the course's recorded content.

## 2. When refunds are not available

- After 7 days from payment, or once more than 10% of the recorded content has been watched.
- If access was suspended or ended for breach of the [Terms of Use](/legal/terms) or the [Acceptable Use policy](/legal/acceptable-use), including account sharing or recording.
- For a certificate already issued.
- For live classes attended. Live classes are part of the course and are not sold or refunded separately.

## 3. How to ask

Write to ${SUPPORT} from your registered email address with your order reference. We will confirm whether the refund is due within 3 working days.

## 4. How refunds are paid

- Refunds go back to the original payment method through our payment gateway, normally within 7 to 10 working days of our approval. Your bank may take longer to show the credit.
- If you used a coupon, the refund is the amount you actually paid.
- We issue a GST credit note against your tax invoice.
- Access to the course ends when the refund is approved.

## 5. If we cancel

If we withdraw a course or cannot provide it for reasons within our control, we will refund the unused portion of your fee on a pro-rata basis.
`,
  },

  shipping: {
    title: 'Shipping and Delivery Policy',
    summary: 'How and when you receive access to what you buy.',
    body: `
## 1. Digital delivery only

All our courses and documents are delivered online. We do not ship any physical goods.

## 2. When access starts

Access starts as soon as your payment is confirmed by our payment gateway, normally within a few minutes. You will receive a confirmation email and a tax invoice, and the course will appear on your dashboard at learn.webwrightacademy.com.

## 3. If access does not appear

If your account has not been updated within 2 hours of a successful payment, write to ${SUPPORT} with your order reference. We will either grant access or refund the payment.

## 4. Certificates

Certificates are issued as PDF files in your dashboard and by email. They can be verified on our website.

## 5. Access period

Each course is available for the period stated on the pricing page at the time of purchase, starting from the date of payment.
`,
  },

  disclaimer: {
    title: 'Disclaimer',
    summary: 'Course content is educational and is not professional advice or a guarantee of employment.',
    body: `
## 1. Educational content only

Courses, live classes, documents and answers to questions are provided to explain software development concepts and practices in general terms. They are not professional, legal or career advice on any particular matter, and do not create a consultancy or employment relationship.

## 2. Technology as on the recording date

Languages, frameworks, libraries and hosting platforms change often through new releases, deprecations and security advisories. Each lesson reflects the versions and practices current on the date it was recorded or last updated. Check the official documentation for the versions you use before relying on it in production.

## 3. No guarantee of outcomes

We do not guarantee any result in an interview, examination or project, or any job offer, placement or other professional outcome from completing a course.

## 4. Worked examples

Code, timings and figures in examples are illustrative. Code shown in lessons is written for teaching; review, test and secure it before using it in a production system.

## 5. Views of faculty

Faculty members express their own professional views, which may not be shared by other engineers or by the maintainers of the tools discussed.

## 6. Take advice

For decisions about a production system, security or compliance, consult a qualified professional who can consider all the facts.
`,
  },

  cookies: {
    title: 'Cookie Policy',
    summary: 'The cookies we use and how to control them.',
    body: `
## 1. What cookies are

Cookies are small files that a website stores in your browser. We use as few as possible.

## 2. Strictly necessary cookies

These are always on, because the Service cannot work without them:

- **codeforge_session** (student platform): keeps you signed in. Ends when you close the browser, or after 30 days if you choose "Keep me signed in".
- **codeforge_device** (student platform): a random identifier that recognises a returning device, so we can tell you about sign-ins from new devices. Up to 400 days.
- **codeforge_admin** (admin panel, staff only): keeps staff signed in. Ends when the browser closes.
- **codeforge_consent** (public website): remembers your cookie choice. 180 days.
- Our bot-protection provider may set a cookie on forms to tell people from automated scripts.

## 3. Analytics (optional)

With your permission we use privacy-friendly analytics to count page visits. It does not build advertising profiles and is configured not to track you across other websites. It is loaded only if you choose "Allow analytics".

## 4. No advertising cookies

We do not use advertising or social-media tracking cookies.

## 5. Changing your choice

Use "Cookie settings" at the bottom of any page on the public website. You can also delete cookies in your browser settings; you will then need to sign in again.
`,
  },

  grievance: {
    title: 'Grievance Redressal',
    summary: 'How to raise a complaint and the timelines we follow.',
    body: `
## 1. Grievance Officer

In line with the Consumer Protection (E-Commerce) Rules, 2020 and the DPDP Act, 2023, our Grievance Officer is:

- **Name:** [Grievance Officer name]
- **Designation:** [Designation]
- **Email:** ${GRIEVANCE}
- **Phone:** [Phone number], [working days and hours]
- **Address:** ${ENTITY}, ${ADDRESS}

## 2. How to raise a grievance

Write to the Grievance Officer with your name, registered email address, order reference (if any) and a description of the problem. Attach any screenshots or documents that help.

## 3. Timelines

- We acknowledge every grievance within **48 hours**.
- We aim to resolve it within **one month** of receipt, and will tell you if we need more information.

## 4. If you are not satisfied

- Consumer complaints: the National Consumer Helpline (1915 or consumerhelpline.gov.in) or the consumer commissions under the Consumer Protection Act, 2019.
- Personal data complaints: the Data Protection Board of India, after first using this process.
`,
  },

  'acceptable-use': {
    title: 'Intellectual Property, Anti-Piracy and Acceptable Use',
    summary: 'Who owns the course material and what you may and may not do with it.',
    body: `
## 1. Ownership

Videos, recordings, slides, PDFs, tests, worked examples and the structure of each course are owned by ${ENTITY} or its faculty and licensors, and are protected by the Copyright Act, 1957.

## 2. What you may do

- Watch and read course material yourself, for your own learning, during your access period.
- Make personal notes in your own words.
- Quote short extracts with attribution for criticism, review or research, as the Copyright Act permits.

## 3. What you must not do

- Record, screen-capture, photograph or download videos or live classes.
- Copy, print, forward, upload, sell or share PDFs or any other material.
- Share your account or password, or let anyone else watch on your account.
- Use tools to bypass the player, the DRM, the watermark or the order in which lessons open.
- Post material from the course on websites, social media or messaging groups.
- Reuse tests or answers to build another course or question bank.

## 4. Watermarks and monitoring

Videos and PDFs carry a visible watermark with your name and part of your mobile number. We monitor sign-ins and devices to detect shared accounts.

## 5. Consequences

If we find a breach, we may suspend or end your access without refund, revoke any certificate, and take action under the Copyright Act, 1957 and other applicable law, including for damages.

## 6. Reporting piracy

If you see our material shared without permission, write to ${SUPPORT}.
`,
  },

  'referral-terms': {
    title: 'Referral Programme Terms',
    summary: 'How referral codes work and the conditions for any reward.',
    body: `
## 1. Your referral code

Every registered student has a personal referral code and link, shown on the dashboard.

## 2. How a referral is recorded

- The person you refer must enter your code (or use your link) when they register. It cannot be added afterwards.
- Each person can be referred once, by one referrer.
- You cannot refer yourself, including through another account.

## 3. Rewards

Any reward for referrals, and its conditions, will be announced on the website before it applies. Until then, referrals are recorded but carry no reward. A reward is not cash and cannot be exchanged for cash unless the announcement says so.

## 4. Misuse

We review referrals that share a device, mobile number or payment details with the referrer. We may cancel referrals and rewards obtained through misuse and suspend the accounts involved.

## 5. Changes

We may change or end the programme at any time. Rewards already earned under announced conditions will be honoured.
`,
  },

  'coupon-terms': {
    title: 'Coupon and Offer Terms',
    summary: 'How coupon codes and discounts apply.',
    body: `
## 1. Using a coupon

- One coupon per order.
- Each coupon has its own validity dates, eligible courses, minimum order value and usage limits, which are checked at checkout.
- Some coupons are for a first purchase only or can be used once per student.

## 2. How the discount is calculated

The discount reduces the taxable value of the course. GST is then charged on the reduced amount, and both are shown on your invoice.

## 3. General conditions

- Coupons have no cash value and cannot be exchanged, transferred after use or combined with other offers.
- If a purchase made with a coupon is refunded, the refund is the amount actually paid.
- We may withdraw a coupon that has been published or shared without our permission.
- Offers shown on the pricing page apply only for the period stated.
`,
  },

  'community-guidelines': {
    title: 'Live Class and Chat Community Guidelines',
    summary: 'How to take part in live classes and what moderators may do.',
    body: `
## 1. In live classes

- Live classes are for registered students of the course. Do not share the class link or your account.
- Do not record or capture the class in any way.

## 2. In the chat

- Keep messages to the topic of the class. Questions are welcome.
- Be courteous to faculty and other students. No abuse, harassment or discriminatory remarks.
- No advertising, links to other services, or requests to contact people privately.
- Do not post confidential information about clients, employers or ongoing cases.
- Messages are limited in length and frequency so that everyone can follow the discussion.

## 3. What moderators may do

Faculty and moderators may delete messages, slow down or lock the chat, mute a participant for the class or permanently, and remove a participant from a class. Serious or repeated breaches may lead to suspension under the [Terms of Use](/legal/terms).

## 4. Records

Chat messages are stored with your name and time, and may be reviewed by staff. See the [Privacy Policy](/legal/privacy).
`,
  },

  'certificate-policy': {
    title: 'Certificate Policy',
    summary: 'When certificates are issued, what they show and how they are verified.',
    body: `
## 1. When a certificate is issued

A certificate is issued automatically when you have completed every required sub-chapter of a course: watched each video in full and passed its test.

## 2. Your name

Before your first certificate is issued you confirm the spelling of your name. After that it can only be corrected by the academy. Write to ${SUPPORT} with proof of the correct spelling.

## 3. What it shows

Your name, the course title, the completion date, a unique certificate number and a QR code that links to the verification page on our website.

## 4. What it is not

A certificate records that you completed a course with us. It is not a degree, diploma or statutory qualification, and does not confer any licence or right to practise. It does not count towards any professional body's continuing education requirement unless we state so for a specific course.

## 5. Verification

Anyone can check a certificate at webwrightacademy.com/verify using the certificate number or the QR code. The page shows the holder's name, the course and the completion date, or that the certificate is not valid.

## 6. Revocation

We may revoke a certificate if the course fee is refunded, or if it was obtained through a breach of the [Terms of Use](/legal/terms) such as account sharing. A revoked certificate shows as revoked on the verification page.
`,
  },
};
