/**
 * Transactional email templates. Plain, specific copy (CLAUDE.md) and a restrained layout that
 * renders in every client: one column, system serif heading, no images, no tracking pixels.
 * Admin-editable templates (EmailTemplate table) replace these in Phase 4.
 */

const ACADEMY = 'Webwright Academy';
const INK = '#1B1814';
const MUTED = '#4A433A';
const RULE = '#DDD4C3';
const NAVY = '#7A2131'; // primary claret (name kept for the template code)
const PAPER = '#F5F0E6';

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatIst(date: Date): string {
  return (
    new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Kolkata',
    }).format(date) + ' IST'
  );
}

interface LayoutInput {
  heading: string;
  paragraphs: string[];
  action?: { label: string; url: string };
  footnote?: string;
}

function layout({ heading, paragraphs, action, footnote }: LayoutInput): {
  html: string;
  text: string;
} {
  const body = paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:${INK};">${escapeHtml(p)}</p>`,
    )
    .join('');
  const button = action
    ? `<p style="margin:24px 0;"><a href="${escapeHtml(action.url)}" style="display:inline-block;background:${NAVY};color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 20px;border-radius:4px;">${escapeHtml(action.label)}</a></p>
       <p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:${MUTED};">If the button does not work, copy this link into your browser:<br><span style="word-break:break-all;">${escapeHtml(action.url)}</span></p>`
    : '';
  const foot = footnote
    ? `<p style="margin:16px 0 0;font-size:13px;line-height:1.5;color:${MUTED};">${escapeHtml(footnote)}</p>`
    : '';

  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:0;background:${PAPER};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAPER};"><tr><td style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;font-family:Arial,Helvetica,sans-serif;">
<tr><td style="padding:0 0 16px;border-bottom:1px solid ${RULE};font-family:Georgia,'Times New Roman',serif;font-size:17px;font-weight:bold;color:${INK};">${ACADEMY}</td></tr>
<tr><td style="padding:24px 0 0;">
<h1 style="margin:0 0 16px;font-family:Georgia,'Times New Roman',serif;font-size:24px;line-height:1.3;color:${INK};">${escapeHtml(heading)}</h1>
${body}${button}${foot}
</td></tr>
<tr><td style="padding:24px 0 0;border-top:1px solid ${RULE};font-size:12px;line-height:1.5;color:${MUTED};">${ACADEMY} · This is an automated message about your account.</td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    ACADEMY,
    '',
    heading,
    '',
    ...paragraphs.flatMap((p) => [p, '']),
    ...(action ? [`${action.label}: ${action.url}`, ''] : []),
    ...(footnote ? [footnote, ''] : []),
    '—',
    `${ACADEMY} · This is an automated message about your account.`,
  ].join('\n');

  return { html, text };
}

const firstName = (fullName: string) => fullName.trim().split(/\s+/)[0] ?? fullName;

export const templates = {
  'verify-email': (d: { fullName: string; url: string; hours: number }): RenderedEmail => ({
    subject: 'Confirm your email address',
    ...layout({
      heading: 'Confirm your email address',
      paragraphs: [
        `Dear ${firstName(d.fullName)},`,
        'Your Webwright Academy account has been created. Please confirm that this email address belongs to you. You need a confirmed address before you can purchase a course.',
      ],
      action: { label: 'Confirm email address', url: d.url },
      footnote: `This link expires in ${d.hours} hours. If you did not create an account, you can ignore this email.`,
    }),
  }),

  'password-reset': (d: { fullName: string; url: string; minutes: number }): RenderedEmail => ({
    subject: 'Reset your password',
    ...layout({
      heading: 'Reset your password',
      paragraphs: [
        `Dear ${firstName(d.fullName)},`,
        'We received a request to reset the password for your Webwright Academy account. Use the link below to choose a new password. Resetting it signs you out on every device.',
      ],
      action: { label: 'Choose a new password', url: d.url },
      footnote: `This link expires in ${d.minutes} minutes and can be used once. If you did not ask for a reset, ignore this email — your password stays the same.`,
    }),
  }),

  'password-changed': (d: {
    fullName: string;
    when: Date;
    supportEmail: string;
  }): RenderedEmail => ({
    subject: 'Your password was changed',
    ...layout({
      heading: 'Your password was changed',
      paragraphs: [
        `Dear ${firstName(d.fullName)},`,
        `The password for your Webwright Academy account was changed on ${formatIst(d.when)}. Other devices have been signed out.`,
        `If you did not make this change, reset your password now and write to ${d.supportEmail}.`,
      ],
    }),
  }),

  'new-sign-in': (d: {
    fullName: string;
    device: string;
    ip: string;
    when: Date;
    signedOutElsewhere: number;
    securityUrl: string;
  }): RenderedEmail => ({
    subject: 'New sign-in to your account',
    ...layout({
      heading: 'New sign-in to your account',
      paragraphs: [
        `Dear ${firstName(d.fullName)},`,
        `Your account was signed in on ${d.device} (IP address ${d.ip}) on ${formatIst(d.when)}.`,
        ...(d.signedOutElsewhere > 0
          ? [
              `Your account can be signed in on a limited number of devices at once, so ${d.signedOutElsewhere === 1 ? 'your earlier session was' : `${d.signedOutElsewhere} earlier sessions were`} signed out.`,
            ]
          : []),
        'If this was you, no action is needed. If not, change your password and sign out of all devices.',
      ],
      action: { label: 'Review account security', url: d.securityUrl },
    }),
  }),

  'enquiry-received': (d: {
    name: string;
    reference: string;
    subject: string;
    message: string;
  }): RenderedEmail => ({
    subject: `We have received your question (${d.reference})`,
    ...layout({
      heading: 'We have received your question',
      paragraphs: [
        `Dear ${firstName(d.name)},`,
        `Thank you for writing to Webwright Academy. Your reference is ${d.reference}. A member of our team will reply to this email address, normally within two working days.`,
        `Your subject: ${d.subject}`,
        `Your message: ${d.message.length > 600 ? `${d.message.slice(0, 600)}…` : d.message}`,
      ],
      footnote:
        'Our replies explain the course and its content. We cannot give legal or tax advice on a particular matter.',
    }),
  }),

  /** Sent when a payment is confirmed; the tax invoice PDF is attached. */
  'payment-receipt': (d: {
    fullName: string;
    courseTitle: string;
    amount: string;
    invoiceNumber: string;
    orderReference: string;
    validUntil: Date;
    free: boolean;
    courseUrl: string;
  }): RenderedEmail => ({
    subject: d.free
      ? `Access confirmed — ${d.courseTitle}`
      : `Payment received — invoice ${d.invoiceNumber}`,
    ...layout({
      heading: d.free ? 'Your access is confirmed' : 'Thank you — your payment is confirmed',
      paragraphs: [
        `Dear ${firstName(d.fullName)},`,
        d.free
          ? `Your coupon covered the full price of ${d.courseTitle}, so no payment was taken.`
          : `We have received ${d.amount} for ${d.courseTitle}.`,
        `Your access runs until ${new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeZone: 'Asia/Kolkata' }).format(d.validUntil)}.`,
        `Invoice ${d.invoiceNumber} is attached. You can also download it from Orders and invoices in your account.`,
      ],
      action: { label: 'Open the course', url: d.courseUrl },
      footnote: `Order ${d.orderReference}. Keep this email for your records.`,
    }),
  }),

  /** Sent when a refund is completed; the credit note PDF is attached. */
  'refund-processed': (d: {
    fullName: string;
    courseTitle: string;
    amount: string;
    creditNoteNumber: string;
    invoiceNumber: string;
    accessEnded: boolean;
  }): RenderedEmail => ({
    subject: `Refund processed — credit note ${d.creditNoteNumber}`,
    ...layout({
      heading: 'Your refund has been processed',
      paragraphs: [
        `Dear ${firstName(d.fullName)},`,
        `We have refunded ${d.amount} against invoice ${d.invoiceNumber} for ${d.courseTitle}. Banks usually show the credit within 5–7 working days.`,
        d.accessEnded
          ? 'Your access to the course has ended. Your invoices and credit notes remain available in your account.'
          : 'Your access to the course is not affected.',
        `Credit note ${d.creditNoteNumber} is attached.`,
      ],
    }),
  }),

  /** Sent when a certificate is issued; the PDF is attached (SPEC §2.10). */
  'certificate-issued': (d: {
    fullName: string;
    courseTitle: string;
    number: string;
    verifyUrl: string;
    dashboardUrl: string;
  }): RenderedEmail => ({
    subject: `Your certificate: ${d.courseTitle}`,
    ...layout({
      heading: 'Congratulations — your certificate is ready',
      paragraphs: [
        `Dear ${firstName(d.fullName)},`,
        `You have completed every lecture and test of ${d.courseTitle}. Certificate ${d.number} is attached and can also be downloaded from your dashboard.`,
        `Anyone can check it at ${d.verifyUrl} or by scanning the QR code on the certificate.`,
      ],
      action: { label: 'Open your dashboard', url: d.dashboardUrl },
    }),
  }),

  /** DPDP "download my data": the export is ready on the student's privacy page (SPEC §4). */
  'data-export-ready': (d: { fullName: string; url: string; days: number }): RenderedEmail => ({
    subject: 'Your data from Webwright Academy is ready',
    ...layout({
      heading: 'Your data is ready to download',
      paragraphs: [
        `Dear ${firstName(d.fullName)},`,
        'As you asked, we have prepared a copy of the personal data we hold about you: your profile, consents, access, orders, progress, test answers, certificates, referrals, live-class attendance and sign-in history.',
        `Sign in and download it from the Your data page within ${d.days} days. After that the file is deleted and you can ask again.`,
      ],
      action: { label: 'Download your data', url: d.url },
    }),
  }),

  /** A data request that could not be carried out, with the reason. */
  'data-request-rejected': (d: {
    fullName: string;
    request: string;
    reason: string;
    supportEmail: string;
  }): RenderedEmail => ({
    subject: `About your request: ${d.request}`,
    ...layout({
      heading: 'We could not complete your request',
      paragraphs: [
        `Dear ${firstName(d.fullName)},`,
        `We have reviewed your request (${d.request.toLowerCase()}) and could not complete it, for this reason:`,
        d.reason,
        `If you think this is wrong, reply to this email or write to ${d.supportEmail}.`,
      ],
    }),
  }),

  /** Sent to the old address once an account has been deleted. */
  'account-deleted': (d: { fullName: string; certificates: number }): RenderedEmail => ({
    subject: 'Your Webwright Academy account has been deleted',
    ...layout({
      heading: 'Your account has been deleted',
      paragraphs: [
        `Dear ${firstName(d.fullName)},`,
        'As you asked, your account has been deleted. Your profile, progress, test answers, sign-in history and live-class records have been erased, and you can no longer sign in.',
        'Invoices and payment records are kept for the period required by GST law and are not used for anything else.',
        ...(d.certificates
          ? [
              `Your ${d.certificates === 1 ? 'certificate remains' : `${d.certificates} certificates remain`} verifiable on our website, so that anyone you have shown it to can still check it.`,
            ]
          : []),
        'You are welcome to register again at any time with the same email address.',
      ],
    }),
  }),

  /** 24 hours and 15 minutes before a live class (SPEC §2.8). */
  'live-reminder': (d: {
    fullName: string;
    title: string;
    courseTitle: string;
    startsAt: Date;
    durationMin: number;
    soon: boolean;
    url: string;
  }): RenderedEmail => ({
    subject: d.soon ? `Starting in 15 minutes: ${d.title}` : `Tomorrow: live class — ${d.title}`,
    ...layout({
      heading: d.soon ? 'Your live class starts in 15 minutes' : 'Reminder: live class',
      paragraphs: [
        `Dear ${firstName(d.fullName)},`,
        `${d.title} (${d.courseTitle}) starts at ${formatIst(d.startsAt)} and runs for about ${d.durationMin} minutes.`,
        'Join from the class page a few minutes early. You can also add the class to your calendar there.',
      ],
      action: { label: 'Open the class page', url: d.url },
    }),
  }),

  'live-cancelled': (d: {
    fullName: string;
    title: string;
    courseTitle: string;
    startsAt: Date;
  }): RenderedEmail => ({
    subject: `Cancelled: live class — ${d.title}`,
    ...layout({
      heading: 'A live class has been cancelled',
      paragraphs: [
        `Dear ${firstName(d.fullName)},`,
        `${d.title} (${d.courseTitle}), planned for ${formatIst(d.startsAt)}, has been cancelled. We will let you know when it is rescheduled.`,
      ],
    }),
  }),

  /** Faculty answered a student's question. The answer itself stays in the portal. */
  'doubt-answered': (d: { fullName: string; subject: string; url: string }): RenderedEmail => ({
    subject: `Faculty replied: ${d.subject}`,
    ...layout({
      heading: 'Your question has a reply',
      paragraphs: [
        `Dear ${firstName(d.fullName)},`,
        `A member of the faculty has replied to your question “${d.subject}”.`,
        'Read the reply in the portal. If it settles things, mark the question resolved; if not, reply there and the faculty will see it.',
      ],
      action: { label: 'Read the reply', url: d.url },
    }),
  }),

  /** A staff reply from the ADMIN enquiries inbox. The body is plain text written by staff. */
  'enquiry-reply': (d: {
    name: string;
    subject: string;
    body: string;
    reference: string;
    staffName: string;
  }): RenderedEmail => ({
    subject: d.subject,
    ...layout({
      heading: d.subject,
      paragraphs: [
        `Dear ${firstName(d.name)},`,
        ...d.body
          .split(/\n{2,}/)
          .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
          .filter(Boolean),
        `${d.staffName}, Webwright Academy`,
      ],
      footnote: `Reference ${d.reference}. Reply to this email if you have further questions.`,
    }),
  }),
} as const;

export type TemplateName = keyof typeof templates;
export type TemplateData<N extends TemplateName> = Parameters<(typeof templates)[N]>[0];
