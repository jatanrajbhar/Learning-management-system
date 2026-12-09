import type { ApiEnv } from '@codeforge/validation';
import { describe, expect, it } from 'vitest';
import { smtpSettings } from './email.provider.js';

const env = (over: Partial<ApiEnv>) =>
  ({ EMAIL_PROVIDER: 'smtp', SMTP_HOST: 'localhost', SMTP_PORT: 1030, ...over }) as ApiEnv;

describe('email provider settings (production adapters)', () => {
  it('local Mailpit: plain SMTP, no credentials', () => {
    expect(smtpSettings(env({}))).toEqual({
      host: 'localhost',
      port: 1030,
      secure: false,
      user: undefined,
      password: undefined,
    });
  });

  it('Resend, SES and ZeptoMail use their SMTP endpoints over TLS with the key as password', () => {
    expect(smtpSettings(env({ EMAIL_PROVIDER: 'resend', SMTP_PASSWORD: 're_key' }))).toEqual({
      host: 'smtp.resend.com',
      port: 465,
      secure: true,
      user: 'resend',
      password: 're_key',
    });
    expect(smtpSettings(env({ EMAIL_PROVIDER: 'zeptomail', SMTP_PASSWORD: 'zk' }))).toMatchObject({
      host: 'smtp.zeptomail.in',
      user: 'emailapikey',
      secure: true,
    });
    expect(
      smtpSettings(env({ EMAIL_PROVIDER: 'ses', SMTP_USER: 'AKIA', SMTP_PASSWORD: 'p' })),
    ).toMatchObject({
      host: 'email-smtp.ap-south-1.amazonaws.com',
      user: 'AKIA',
    });
  });

  it('an explicit host and port override the preset (e.g. another SES region, STARTTLS on 587)', () => {
    expect(
      smtpSettings(
        env({
          EMAIL_PROVIDER: 'ses',
          SMTP_HOST: 'email-smtp.eu-west-1.amazonaws.com',
          SMTP_PORT: 587,
          SMTP_USER: 'u',
          SMTP_PASSWORD: 'p',
        }),
      ),
    ).toEqual({
      host: 'email-smtp.eu-west-1.amazonaws.com',
      port: 587,
      secure: false,
      user: 'u',
      password: 'p',
    });
  });
});
