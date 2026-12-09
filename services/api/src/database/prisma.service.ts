import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { createPrismaAdapter, PrismaClient } from '@codeforge/db';
import type { ApiEnv } from '@codeforge/validation';
import { API_ENV } from '../config/env.js';

/**
 * The API's single database client. Inject this into services:
 *   constructor(private readonly prisma: PrismaService) {}
 *   this.prisma.user.findUnique(...)
 * Use this.prisma.$transaction for money, progress and quiz attempts (CLAUDE.md).
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor(@Inject(API_ENV) env: ApiEnv) {
    super({
      adapter: createPrismaAdapter(env.DATABASE_URL, env.DATABASE_CA_CERT),
      log: ['warn', 'error'],
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  async ping(): Promise<void> {
    await this.$queryRaw`SELECT 1`;
  }
}
