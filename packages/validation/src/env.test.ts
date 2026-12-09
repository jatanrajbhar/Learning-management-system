import { describe, expect, it } from 'vitest';
import { apiEnvSchema, assertPaymentConfig, assertProductionSafe } from './env.js';

const base = {
  API_PUBLIC_URL: 'http://localhost:4000',
  DATABASE_URL: 'postgresql://codeforge:codeforge@localhost:5432/codeforge',
  REDIS_URL: 'redis://localhost:6379',
  CORS_ORIGINS: 'http://localhost:3000, http://localhost:3001,http://localhost:3002',
  SITE_URL: 'http://localhost:3000',
  LEARN_URL: 'http://localhost:3001',
  ADMIN_URL: 'http://localhost:3002',
  SESSION_SECRET: 'x'.repeat(48),
  ENCRYPTION_KEY: btoa('k'.repeat(32)),
  S3_ENDPOINT: 'http://localhost:9000',
  S3_ACCESS_KEY: 'codeforge',
  S3_SECRET_KEY: 'codeforge-secret',
  S3_BUCKET_PRIVATE: 'codeforge-private',
  EMAIL_FROM: 'Webwright Academy <no-reply@localhost>',
  RAZORPAY_WEBHOOK_SECRET: 'webhook-secret-0123456789',
};

describe('apiEnvSchema', () => {
  it('parses a complete local environment with defaults', () => {
    const env = apiEnvSchema.parse(base);
    expect(env.API_PORT).toBe(4000);
    expect(env.CORS_ORIGINS).toEqual([
      'http://localhost:3000',
      'http://localhost:3001',
      'http://localhost:3002',
    ]);
    expect(env.S3_FORCE_PATH_STYLE).toBe(true);
    expect(env.VIDEO_PROVIDER).toBe('dev');
  });

  it('accepts hosted services: TLS Redis, postgres:// URLs and a one-line CA certificate', () => {
    const env = apiEnvSchema.parse({
      ...base,
      REDIS_URL: 'rediss://default:secret@example.upstash.io:6379',
      DATABASE_URL: 'postgres://postgres.ref:pw@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres',
      DATABASE_CA_CERT: '-----BEGIN CERTIFICATE-----\\nMIIB\\n-----END CERTIFICATE-----',
    });
    expect(env.REDIS_URL.startsWith('rediss://')).toBe(true);
    expect(env.DATABASE_CA_CERT).toBe('-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----');
    expect(apiEnvSchema.parse({ ...base, DATABASE_CA_CERT: '  ' }).DATABASE_CA_CERT).toBeUndefined();
    expect(apiEnvSchema.safeParse({ ...base, REDIS_URL: 'http://localhost:6379' }).success).toBe(false);
    expect(apiEnvSchema.safeParse({ ...base, DATABASE_URL: 'mysql://localhost/db' }).success).toBe(false);
  });

  it('rejects a short session secret and a wrong-size encryption key', () => {
    const result = apiEnvSchema.safeParse({
      ...base,
      SESSION_SECRET: 'short',
      ENCRYPTION_KEY: btoa('too-short'),
    });
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((i) => i.path[0]);
    expect(paths).toContain('SESSION_SECRET');
    expect(paths).toContain('ENCRYPTION_KEY');
  });
});

describe('assertProductionSafe', () => {
  it('refuses the non-DRM dev video provider in production', () => {
    const env = apiEnvSchema.parse({
      ...base,
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://webwrightacademy.com',
    });
    expect(() => assertProductionSafe(env)).toThrow(/VIDEO_PROVIDER=dev/);
  });

  it('allows anything in development', () => {
    expect(() => assertProductionSafe(apiEnvSchema.parse(base))).not.toThrow();
  });

  it('requires staff two-factor by default and refuses to switch it off in production', () => {
    expect(apiEnvSchema.parse(base).ADMIN_REQUIRE_TOTP).toBe(true);
    expect(apiEnvSchema.parse({ ...base, ADMIN_REQUIRE_TOTP: 'false' }).ADMIN_REQUIRE_TOTP).toBe(
      false,
    );
    const env = apiEnvSchema.parse({
      ...base,
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://webwrightacademy.com',
      VIDEO_PROVIDER: 'vdocipher',
      EMAIL_PROVIDER: 'ses',
      SMTP_USER: 'AKIAEXAMPLE',
      SMTP_PASSWORD: 'smtp-secret',
      TURNSTILE_SECRET_KEY: 'secret',
      ADMIN_REQUIRE_TOTP: 'false',
    });
    expect(() => assertProductionSafe(env)).toThrow(/ADMIN_REQUIRE_TOTP=false is not allowed/);
  });

  it('refuses simulated payments and Razorpay test keys in production', () => {
    const prod = {
      ...base,
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://webwrightacademy.com',
      VIDEO_PROVIDER: 'vdocipher',
      VDOCIPHER_API_SECRET: 'x',
      EMAIL_PROVIDER: 'ses',
      SMTP_USER: 'AKIAEXAMPLE',
      SMTP_PASSWORD: 'smtp-secret',
      TURNSTILE_SECRET_KEY: 'secret',
      LIVEKIT_URL: 'https://live.example.com',
      LIVEKIT_PUBLIC_URL: 'wss://live.example.com',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'a-very-long-livekit-secret-0123456789',
    };
    expect(() => assertProductionSafe(apiEnvSchema.parse(prod))).toThrow(/PAYMENT_PROVIDER=fake/);
    expect(() =>
      assertProductionSafe(
        apiEnvSchema.parse({
          ...prod,
          PAYMENT_PROVIDER: 'razorpay',
          RAZORPAY_KEY_ID: 'rzp_test_abc',
        }),
      ),
    ).toThrow(/test-mode key/);
    expect(() =>
      assertProductionSafe(
        apiEnvSchema.parse({
          ...prod,
          PAYMENT_PROVIDER: 'razorpay',
          RAZORPAY_KEY_ID: 'rzp_live_abc',
        }),
      ),
    ).not.toThrow();
  });

  it('needs the SMTP key for a production email provider (and the user name for SES)', () => {
    const prod = {
      ...base,
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://webwrightacademy.com',
      VIDEO_PROVIDER: 'vdocipher',
      VDOCIPHER_API_SECRET: 'x',
      TURNSTILE_SECRET_KEY: 'secret',
    };
    const problems = (extra: Record<string, string>) => {
      try {
        assertProductionSafe(apiEnvSchema.parse({ ...prod, ...extra }));
        return '';
      } catch (error) {
        return (error as Error).message;
      }
    };
    expect(problems({ EMAIL_PROVIDER: 'zeptomail' })).toMatch(
      /SMTP_PASSWORD \(the zeptomail SMTP key\)/,
    );
    expect(problems({ EMAIL_PROVIDER: 'zeptomail', SMTP_PASSWORD: 'k' })).not.toMatch(/SMTP_/);
    expect(problems({ EMAIL_PROVIDER: 'ses', SMTP_PASSWORD: 'k' })).toMatch(/SMTP_USER/);
    // An empty value in an .env file counts as not set.
    expect(
      apiEnvSchema.parse({ ...base, SMTP_USER: '', SMTP_PASSWORD: '' }).SMTP_PASSWORD,
    ).toBeUndefined();
  });

  it('needs Razorpay keys whenever Razorpay is selected', () => {
    expect(() =>
      assertPaymentConfig(apiEnvSchema.parse({ ...base, PAYMENT_PROVIDER: 'razorpay' })),
    ).toThrow(/RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET/);
    expect(() => assertPaymentConfig(apiEnvSchema.parse(base))).not.toThrow();
  });

  it('requires LiveKit settings with wss:// in production', () => {
    const prod = {
      ...base,
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://webwrightacademy.com',
      VIDEO_PROVIDER: 'vdocipher',
      VDOCIPHER_API_SECRET: 'x',
      EMAIL_PROVIDER: 'ses',
      SMTP_USER: 'AKIAEXAMPLE',
      SMTP_PASSWORD: 'smtp-secret',
      TURNSTILE_SECRET_KEY: 'secret',
      PAYMENT_PROVIDER: 'razorpay',
      RAZORPAY_KEY_ID: 'rzp_live_abc',
    };
    expect(() => assertProductionSafe(apiEnvSchema.parse(prod))).toThrow(
      /LIVEKIT_URL, LIVEKIT_PUBLIC_URL/,
    );
    const live = {
      ...prod,
      LIVEKIT_URL: 'https://live.example.com',
      LIVEKIT_PUBLIC_URL: 'ws://live.example.com',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'a-very-long-livekit-secret-0123456789',
    };
    expect(() => assertProductionSafe(apiEnvSchema.parse(live))).toThrow(/wss:/);
    expect(() =>
      assertProductionSafe(
        apiEnvSchema.parse({ ...live, LIVEKIT_PUBLIC_URL: 'wss://live.example.com' }),
      ),
    ).not.toThrow();
  });

  it('DEMO_MODE waives the third-party accounts, but never two-factor or https', () => {
    const minimal = {
      ...base,
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://webwrightacademy.com',
      DEMO_MODE: 'true',
    };
    // None of VIDEO_PROVIDER, EMAIL_PROVIDER, TURNSTILE_SECRET_KEY, LiveKit or Razorpay are set,
    // and PAYMENT_PROVIDER defaults to 'fake' — all waived by DEMO_MODE.
    expect(() => assertProductionSafe(apiEnvSchema.parse(minimal))).not.toThrow();

    // Staff two-factor and https-only CORS are not third-party accounts: still enforced.
    expect(() =>
      assertProductionSafe(apiEnvSchema.parse({ ...minimal, ADMIN_REQUIRE_TOTP: 'false' })),
    ).toThrow(/ADMIN_REQUIRE_TOTP=false is not allowed/);
    expect(() =>
      assertProductionSafe(
        apiEnvSchema.parse({ ...minimal, CORS_ORIGINS: 'http://webwrightacademy.com' }),
      ),
    ).toThrow(/CORS_ORIGINS must be https/);
  });
});
