import type { INestApplication, Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { argon2id, hash } from 'argon2';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp, configureWebSockets } from '../src/bootstrap.js';
import { loadEnv } from '../src/config/env.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { CaptureEmailProvider, EMAIL_PROVIDER } from '../src/email/email.provider.js';
import { RedisService } from '../src/redis/redis.service.js';
import { TurnstileService } from '../src/security/turnstile.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { ApiError } from '../src/common/api-error.js';

export const LEARN_ORIGIN = 'http://localhost:3001';
export const ADMIN_ORIGIN = 'http://localhost:3002';

/** Turnstile stand-in: any token passes except "fail". */
export const fakeTurnstile = {
  async assertHuman(token: string | undefined) {
    if (token === 'fail') throw ApiError.badRequest('human_check_failed', 'Human check failed.');
  },
};

export interface Harness {
  app: INestApplication;
  prisma: PrismaService;
  redis: RedisService;
  mail: CaptureEmailProvider;
  settings: SettingsService;
  /** Base URL when created with { listen: true } (for Socket.IO clients). */
  url: string | null;
  close(): Promise<void>;
}

export async function createHarness(
  options: { imports?: Type[]; controllers?: Type[]; listen?: boolean } = {},
): Promise<Harness> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule, ...(options.imports ?? [])],
    controllers: options.controllers ?? [],
  })
    .overrideProvider(TurnstileService)
    .useValue(fakeTurnstile)
    .compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    rawBody: true,
    logger: ['error'],
  });
  configureApp(app, loadEnv());
  // Chat over the Redis adapter only where a test talks to the socket (it needs a listening server).
  if (options.listen) await configureWebSockets(app, loadEnv());
  await app.init();
  let url: string | null = null;
  if (options.listen) {
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  }

  return {
    app,
    prisma: app.get(PrismaService),
    redis: app.get(RedisService),
    mail: app.get(EMAIL_PROVIDER) as CaptureEmailProvider,
    settings: app.get(SettingsService),
    url,
    close: () => app.close(),
  };
}

/** Empty every table and Redis DB 15, then add the reference rows auth needs. */
export async function resetState(h: Harness): Promise<void> {
  const tables = await h.prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await h.prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${tables.map((t) => `"public"."${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`,
  );
  await h.redis.client.flushdb();
  h.mail.clear();
  h.settings.invalidate();

  for (const [slug, title] of [
    ['terms', 'Terms of Use'],
    ['privacy', 'Privacy Policy'],
  ] as const) {
    await h.prisma.legalDocument.create({
      data: {
        slug,
        title,
        versions: {
          create: [
            { version: 1, body: 'v1' },
            { version: 2, body: 'v2' },
          ],
        },
      },
    });
  }
}

/** A supertest agent that keeps cookies and sends the given Origin (as a browser would). */
export function browser(
  h: Harness,
  origin = LEARN_ORIGIN,
  userAgent = 'Mozilla/5.0 (Windows NT 10.0) Chrome/150.0',
) {
  const agent = request.agent(h.app.getHttpServer());
  return {
    agent,
    get: (path: string) => agent.get(path).set('Origin', origin).set('User-Agent', userAgent),
    post: (path: string, body?: object) =>
      agent
        .post(path)
        .set('Origin', origin)
        .set('User-Agent', userAgent)
        .send(body ?? {}),
    delete: (path: string) => agent.delete(path).set('Origin', origin).set('User-Agent', userAgent),
    put: (path: string, body?: object) =>
      agent
        .put(path)
        .set('Origin', origin)
        .set('User-Agent', userAgent)
        .send(body ?? {}),
    patch: (path: string, body?: object) =>
      agent
        .patch(path)
        .set('Origin', origin)
        .set('User-Agent', userAgent)
        .send(body ?? {}),
    /** Multipart upload (field "file" plus text fields). */
    upload: (
      path: string,
      file: { buffer: Buffer; filename: string; contentType: string },
      fields: Record<string, string> = {},
    ) => {
      let req = agent
        .post(path)
        .set('Origin', origin)
        .set('User-Agent', userAgent)
        .attach('file', file.buffer, { filename: file.filename, contentType: file.contentType });
      for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
      return req;
    },
  };
}

export const STUDENT = {
  fullName: 'Aditi Rao',
  email: 'aditi.rao@example.com',
  mobile: '98200 00001',
  password: 'Closures-And-Scope-2026!',
  stateCode: '27',
  profession: 'SOFTWARE_DEVELOPER',
  acceptTerms: true,
  turnstileToken: 'ok',
};

/** Pulls the single-use token out of an emailed link. */
export function tokenFromEmail(text: string, path: string): string {
  const match = text.match(new RegExp(`${path}\\?token=([A-Za-z0-9_-]{43})`));
  if (!match?.[1]) throw new Error(`No ${path} link in email:\n${text}`);
  return match[1];
}

export function cookieFrom(
  res: { headers: Record<string, unknown> },
  name: string,
): string | undefined {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? (raw as string[]) : raw ? [String(raw)] : [];
  return list.find((c) => c.startsWith(`${name}=`));
}

export async function createAdmin(
  h: Harness,
  input: {
    email: string;
    password: string;
    role: string;
    permissions: string[];
    status?: 'ACTIVE' | 'DISABLED';
  },
) {
  const role = await h.prisma.role.upsert({
    where: { name: input.role },
    update: {},
    create: { name: input.role, permissions: input.permissions, isSystem: true },
  });
  return h.prisma.adminUser.create({
    data: {
      email: input.email,
      passwordHash: await hash(input.password, { type: argon2id }),
      fullName: `${input.role} User`,
      roleId: role.id,
      status: input.status ?? 'ACTIVE',
    },
  });
}
