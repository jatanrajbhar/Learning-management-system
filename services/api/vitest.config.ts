import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

/**
 * Integration tests (*.int.test.ts) run against real Postgres and Redis from docker-compose,
 * using a separate database (codeforge_test) and Redis DB 15 so development data is never touched.
 * Start the infrastructure first: `docker compose up -d`.
 */
const TEST_ENV = {
  NODE_ENV: 'test',
  API_PUBLIC_URL: 'http://localhost:4000',
  DATABASE_URL:
    process.env.TEST_DATABASE_URL ?? 'postgresql://codeforge:codeforge_local_only@localhost:5440/codeforge_test',
  REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6390/15',
  CORS_ORIGINS: 'http://localhost:3000,http://localhost:3001,http://localhost:3002',
  SITE_URL: 'http://localhost:3000',
  LEARN_URL: 'http://localhost:3001',
  ADMIN_URL: 'http://localhost:3002',
  SESSION_SECRET: 'test-session-secret-test-session-secret-0123',
  ENCRYPTION_KEY: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
  S3_ENDPOINT: 'http://localhost:9010',
  S3_ACCESS_KEY: 'codeforge_local',
  S3_SECRET_KEY: 'codeforge_local_secret_only',
  S3_BUCKET_PRIVATE: 'codeforge-test',
  EMAIL_PROVIDER: 'capture',
  EMAIL_DELIVERY: 'inline',
  EMAIL_FROM: 'Webwright Academy <no-reply@test.local>',
  TRUST_PROXY_HOPS: '1',
  PAYMENT_PROVIDER: 'fake',
  RAZORPAY_WEBHOOK_SECRET: 'test-webhook-secret-0123456789',
  // LiveKit server calls are replaced by a recorder in tests; tokens and webhook signatures are real.
  LIVEKIT_URL: 'http://livekit.test',
  LIVEKIT_PUBLIC_URL: 'ws://livekit.test',
  LIVEKIT_API_KEY: 'test_key',
  LIVEKIT_API_SECRET: 'test-livekit-secret-0123456789abcdef',
};

export default defineConfig({
  // esbuild cannot emit decorator metadata, which Nest's dependency injection needs; SWC can.
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    environment: 'node',
    env: TEST_ENV,
    globalSetup: ['./test/global-setup.ts'],
    // Integration files share one database: run files one at a time.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
