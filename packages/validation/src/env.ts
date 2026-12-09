import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const csv = z
  .string()
  .transform((v) =>
    v
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.url()).min(1));

/** services/api environment. Parsed once at boot; the process exits on any error. */
export const apiEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_PUBLIC_URL: z.url(),

  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'DATABASE_URL must be a postgresql:// URL.'),
  /**
   * PEM certificate of the database's certificate authority (Supabase: Database settings → SSL
   * Configuration). When set, the connection is encrypted and the server certificate is verified.
   * Line breaks may be written as \n so the value fits in one environment variable.
   */
  DATABASE_CA_CERT: z
    .string()
    .optional()
    .transform((v) => (v?.trim() ? v.replace(/\\n/g, '\n') : undefined)),
  /** redis:// locally; rediss:// (TLS) for hosted Redis such as Upstash or Railway's public URL. */
  REDIS_URL: z.string().regex(/^rediss?:\/\//, 'REDIS_URL must be a redis:// or rediss:// URL.'),

  /** Exact origins allowed by CORS: the three frontends only. */
  CORS_ORIGINS: csv,
  SITE_URL: z.url(),
  LEARN_URL: z.url(),
  ADMIN_URL: z.url(),

  /** Used to sign session cookies and other HMACs. */
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters.'),
  /** 32-byte key, base64, used to encrypt TOTP secrets at rest. */
  ENCRYPTION_KEY: z.string().refine((v) => {
    try {
      return atob(v).length === 32;
    } catch {
      return false;
    }
  }, 'ENCRYPTION_KEY must be 32 bytes, base64.'),

  S3_ENDPOINT: z.url(),
  S3_REGION: z.string().min(1).default('ap-south-1'),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  S3_BUCKET_PRIVATE: z.string().min(3),
  S3_FORCE_PATH_STYLE: booleanString.default(true),

  /** "capture" keeps messages in memory (automated tests only; refused in production). */
  EMAIL_PROVIDER: z.enum(['smtp', 'resend', 'ses', 'zeptomail', 'capture']).default('smtp'),
  EMAIL_FROM: z.string().min(3),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().default(1025),
  /** SMTP credentials. For resend / ses / zeptomail the password is the provider's API key or SMTP password. */
  SMTP_USER: z
    .string()
    .optional()
    .transform((v) => v || undefined),
  SMTP_PASSWORD: z
    .string()
    .optional()
    .transform((v) => v || undefined),
  /** "queue" sends through BullMQ with retries; "inline" sends during the request (tests). */
  EMAIL_DELIVERY: z.enum(['queue', 'inline']).default('queue'),

  /** Cloudflare Turnstile secret. Optional in development (verification skipped), required in production. */
  TURNSTILE_SECRET_KEY: z.string().optional(),

  /**
   * Number of trusted reverse-proxy hops in front of the API (Next.js rewrite proxy, load balancer).
   * Used to read the real client IP for rate limiting and audit logs.
   */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),

  /**
   * Staff two-factor authentication (SPEC §3: mandatory). Can be switched off for local
   * development only; production refuses to start with it off.
   */
  ADMIN_REQUIRE_TOTP: booleanString.default(true),

  /**
   * Opt-in, for a demo or test deployment only: lets the server start in production without a
   * real email provider, Turnstile, VdoCipher, LiveKit or live Razorpay keys. Email goes nowhere
   * (template rendering and the log still run), video falls back to its no-DRM development mode,
   * payments use the no-money "fake" gateway with a "simulate payment" button in place of
   * Razorpay Checkout, and live classes show "not set up on this server yet" until LiveKit is
   * configured. Staff two-factor and HTTPS-only CORS stay required either way: this flag is about
   * the paid/third-party features, never about those. Never set this on a deployment that takes
   * real students or real money.
   */
  DEMO_MODE: booleanString.default(false),

  VIDEO_PROVIDER: z.enum(['dev', 'vdocipher']).default('dev'),
  /** VdoCipher API secret: reads video duration when linking, and issues playback tokens (Phase 6). */
  VDOCIPHER_API_SECRET: z.string().optional(),

  /**
   * "razorpay" takes real (or Razorpay test-mode) payments. "fake" is for local development and
   * automated tests: orders get a fake Razorpay id and a "simulate payment" endpoint sends a signed
   * webhook through the same verification path. Production refuses "fake".
   */
  PAYMENT_PROVIDER: z.enum(['fake', 'razorpay']).default('fake'),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  /**
   * LiveKit (live classes). LIVEKIT_URL is used by the API (http/https); LIVEKIT_PUBLIC_URL is
   * where browsers connect (ws/wss). Without these, live classes report that they are not set up.
   */
  LIVEKIT_URL: z.url().optional(),
  LIVEKIT_PUBLIC_URL: z.url().optional(),
  LIVEKIT_API_KEY: z.string().optional(),
  LIVEKIT_API_SECRET: z
    .string()
    .min(32, 'LIVEKIT_API_SECRET must be at least 32 characters.')
    .optional(),
  /** S3 endpoint as seen from the Egress container, when it differs from S3_ENDPOINT (local Docker). */
  LIVEKIT_EGRESS_S3_ENDPOINT: z.url().optional(),

  /** Secret set on the webhook in the Razorpay dashboard; signs every webhook body (HMAC-SHA256). */
  RAZORPAY_WEBHOOK_SECRET: z
    .string()
    .min(16, 'RAZORPAY_WEBHOOK_SECRET must be at least 16 characters.'),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

/** Razorpay keys must be present whenever the real provider is selected, in any environment. */
export function assertPaymentConfig(env: ApiEnv): void {
  if (env.PAYMENT_PROVIDER !== 'razorpay') return;
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    throw new Error(
      'RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are required when PAYMENT_PROVIDER=razorpay.',
    );
  }
}

/**
 * Production guard: refuse unsafe combinations at boot.
 * (e.g. the non-DRM dev video provider must never run in production.)
 */
export function assertProductionSafe(env: ApiEnv): void {
  if (env.NODE_ENV !== 'production') return;
  const problems: string[] = [];
  // Required regardless of DEMO_MODE: staff two-factor and HTTPS-only origins are not about
  // third-party accounts, so there is no reason to waive them for a demo.
  if (!env.ADMIN_REQUIRE_TOTP)
    problems.push('ADMIN_REQUIRE_TOTP=false is not allowed in production (SPEC §3).');
  if (env.CORS_ORIGINS.some((o) => o.startsWith('http://')))
    problems.push('CORS_ORIGINS must be https in production.');
  if (env.LIVEKIT_PUBLIC_URL?.startsWith('ws://'))
    problems.push('LIVEKIT_PUBLIC_URL must use wss:// in production.');

  if (!env.DEMO_MODE) {
    if (env.VIDEO_PROVIDER === 'dev')
      problems.push('VIDEO_PROVIDER=dev is not allowed in production (or set DEMO_MODE=true).');
    if (env.EMAIL_PROVIDER === 'smtp' && env.SMTP_HOST === 'localhost')
      problems.push('Configure a real email provider for production (or set DEMO_MODE=true).');
    if (env.EMAIL_PROVIDER === 'capture')
      problems.push('EMAIL_PROVIDER=capture is for automated tests only.');
    if (['resend', 'ses', 'zeptomail'].includes(env.EMAIL_PROVIDER) && !env.SMTP_PASSWORD)
      problems.push(`SMTP_PASSWORD (the ${env.EMAIL_PROVIDER} SMTP key) is required.`);
    if (env.EMAIL_PROVIDER === 'ses' && !env.SMTP_USER)
      problems.push('SMTP_USER (the SES SMTP user name) is required with EMAIL_PROVIDER=ses.');
    if (!env.TURNSTILE_SECRET_KEY)
      problems.push('TURNSTILE_SECRET_KEY is required in production (or set DEMO_MODE=true).');
    if (env.VIDEO_PROVIDER === 'vdocipher' && !env.VDOCIPHER_API_SECRET)
      problems.push('VDOCIPHER_API_SECRET is required when VIDEO_PROVIDER=vdocipher.');
    if (!env.LIVEKIT_URL || !env.LIVEKIT_PUBLIC_URL || !env.LIVEKIT_API_KEY || !env.LIVEKIT_API_SECRET)
      problems.push(
        'LIVEKIT_URL, LIVEKIT_PUBLIC_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET are required in production (or set DEMO_MODE=true).',
      );
    if (env.PAYMENT_PROVIDER === 'fake')
      problems.push('PAYMENT_PROVIDER=fake is not allowed in production (or set DEMO_MODE=true).');
    if (env.RAZORPAY_KEY_ID?.startsWith('rzp_test_'))
      problems.push('RAZORPAY_KEY_ID is a test-mode key; use the live key in production.');
  }
  if (problems.length) throw new Error(problems.join(' '));
}

/** Public env shared by the three Next.js apps (only NEXT_PUBLIC_* reaches the browser). */
export const webEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: z.url(),
  NEXT_PUBLIC_SITE_URL: z.url(),
  NEXT_PUBLIC_LEARN_URL: z.url(),
  NEXT_PUBLIC_ADMIN_URL: z.url(),
});

export type WebEnv = z.infer<typeof webEnvSchema>;

export function formatEnvError(error: z.ZodError): string {
  return error.issues.map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`).join('\n');
}
