import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { HealthController } from './health.controller.js';

async function createApp(overrides: { db?: () => Promise<void>; redis?: () => Promise<void> }) {
  const moduleRef = await Test.createTestingModule({
    controllers: [HealthController],
    providers: [
      { provide: PrismaService, useValue: { ping: vi.fn(overrides.db ?? (async () => {})) } },
      { provide: RedisService, useValue: { ping: vi.fn(overrides.redis ?? (async () => {})) } },
    ],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  return app;
}

describe('GET /health', () => {
  let app: INestApplication | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('returns 200 when the database and Redis respond', async () => {
    app = await createApp({});
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.checks.database.ok).toBe(true);
    expect(res.body.checks.redis.ok).toBe(true);
  });

  it('returns 503 and names the failing dependency', async () => {
    app = await createApp({
      redis: async () => {
        throw new Error('connect ECONNREFUSED');
      },
    });
    const res = await request(app.getHttpServer()).get('/health').expect(503);
    expect(res.body.status).toBe('degraded');
    expect(res.body.checks.database.ok).toBe(true);
    expect(res.body.checks.redis).toMatchObject({ ok: false, error: 'connect ECONNREFUSED' });
  });
});
