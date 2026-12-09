import type { ApiEnv } from '@codeforge/validation';
import { createTransport, type Transporter } from 'nodemailer';

export interface EmailAttachment {
  filename: string;
  contentType: string;
  content: Buffer;
}

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachment[];
}

/** Adapter interface: SMTP (Mailpit) locally; Resend / Amazon SES / ZeptoMail in production. */
export interface EmailProvider {
  readonly name: string;
  send(message: OutgoingEmail): Promise<{ messageId?: string }>;
}

export const EMAIL_PROVIDER = Symbol('EMAIL_PROVIDER');

export interface SmtpSettings {
  host: string;
  port: number;
  /** TLS from the first byte (port 465); otherwise STARTTLS, required unless local. */
  secure: boolean;
  user?: string;
  password?: string;
}

/**
 * Resend, Amazon SES and ZeptoMail all accept authenticated SMTP, so one adapter serves all
 * three; only the host, port and user name differ. SMTP_HOST / SMTP_PORT / SMTP_USER override
 * the preset (for example, an SES region other than Mumbai).
 */
export function smtpSettings(env: ApiEnv): SmtpSettings {
  const custom = env.SMTP_HOST !== 'localhost' ? env.SMTP_HOST : undefined;
  const preset: Record<string, { host: string; port: number; user?: string }> = {
    resend: { host: 'smtp.resend.com', port: 465, user: 'resend' },
    ses: { host: 'email-smtp.ap-south-1.amazonaws.com', port: 465 },
    zeptomail: { host: 'smtp.zeptomail.in', port: 465, user: 'emailapikey' },
  };
  const p = preset[env.EMAIL_PROVIDER];
  if (!p) {
    return {
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      user: env.SMTP_USER,
      password: env.SMTP_PASSWORD,
    };
  }
  const port = custom ? env.SMTP_PORT : p.port;
  return {
    host: custom ?? p.host,
    port,
    secure: port === 465,
    user: env.SMTP_USER ?? p.user,
    password: env.SMTP_PASSWORD,
  };
}

export class SmtpEmailProvider implements EmailProvider {
  private readonly transport: Transporter;

  constructor(
    readonly name: string,
    private readonly from: string,
    settings: SmtpSettings,
  ) {
    const local = settings.host === 'localhost' || settings.host === '127.0.0.1';
    this.transport = createTransport({
      host: settings.host,
      port: settings.port,
      secure: settings.secure,
      // Mailpit locally speaks plain SMTP; anything else must use TLS.
      ...(local ? { ignoreTLS: true } : { requireTLS: true }),
      ...(settings.user && settings.password
        ? { auth: { user: settings.user, pass: settings.password } }
        : {}),
    });
  }

  async send(message: OutgoingEmail) {
    const info = await this.transport.sendMail({ from: this.from, ...message });
    return { messageId: info.messageId };
  }
}

/** Keeps messages in memory. Automated tests only (refused in production by assertProductionSafe). */
export class CaptureEmailProvider implements EmailProvider {
  readonly name = 'capture';
  readonly messages: OutgoingEmail[] = [];

  async send(message: OutgoingEmail) {
    this.messages.push(message);
    return { messageId: `capture-${this.messages.length}` };
  }

  to(address: string): OutgoingEmail[] {
    return this.messages.filter((m) => m.to === address);
  }

  clear(): void {
    this.messages.length = 0;
  }
}

export function createEmailProvider(env: ApiEnv): EmailProvider {
  switch (env.EMAIL_PROVIDER) {
    case 'capture':
      return new CaptureEmailProvider();
    default:
      return new SmtpEmailProvider(env.EMAIL_PROVIDER, env.EMAIL_FROM, smtpSettings(env));
  }
}
