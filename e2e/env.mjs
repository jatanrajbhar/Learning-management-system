/**
 * One place for the end-to-end environment. Everything runs on its own ports, database, Redis
 * database and storage bucket, so a run never touches your development data or `pnpm dev`.
 */
export const PORTS = { api: 4100, site: 3100, learn: 3101, admin: 3102 };
export const URLS = {
  api: `http://localhost:${PORTS.api}`,
  site: `http://localhost:${PORTS.site}`,
  learn: `http://localhost:${PORTS.learn}`,
  admin: `http://localhost:${PORTS.admin}`,
};

const pg = process.env.E2E_POSTGRES_URL ?? 'postgresql://codeforge:codeforge_local_only@localhost:5440';
export const DATABASE_URL = `${pg}/codeforge_e2e`;
export const REDIS_URL = process.env.E2E_REDIS_URL ?? 'redis://localhost:6390/7';
export const MAILPIT_URL = process.env.E2E_MAILPIT_URL ?? 'http://localhost:8030';

/** The API's environment for the run (secrets are throwaway local values). */
export const apiEnv = {
  NODE_ENV: 'development',
  API_PORT: String(PORTS.api),
  API_PUBLIC_URL: URLS.api,
  DATABASE_URL,
  REDIS_URL,
  SITE_URL: URLS.site,
  LEARN_URL: URLS.learn,
  ADMIN_URL: URLS.admin,
  CORS_ORIGINS: [URLS.site, URLS.learn, URLS.admin].join(','),
  S3_BUCKET_PRIVATE: 'codeforge-e2e',
  EMAIL_PROVIDER: 'smtp',
  EMAIL_DELIVERY: 'inline',
  PAYMENT_PROVIDER: 'fake',
  VIDEO_PROVIDER: 'dev',
  TURNSTILE_SECRET_KEY: '',
  ADMIN_REQUIRE_TOTP: 'false',
};

/** Build- and run-time environment for the three Next.js apps. */
export const nextEnv = {
  NEXT_DIST_DIR: '.next-e2e',
  API_INTERNAL_URL: URLS.api,
  NEXT_PUBLIC_API_URL: URLS.api,
  NEXT_PUBLIC_SITE_URL: URLS.site,
  NEXT_PUBLIC_LEARN_URL: URLS.learn,
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: '',
};

/** The short course every run creates: one 20-second lecture and its test. */
export const E2E_COURSE = {
  slug: 'e2e-async-javascript',
  title: 'Async JavaScript — Test Course',
  lectureSeconds: 20,
};
