import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import type { ApiEnv } from '@codeforge/validation';
import { Redis } from 'ioredis';
import { API_ENV } from '../config/env.js';

/**
 * Shared Redis connection: sessions, rate limits, leaderboard cache, live counts.
 * BullMQ and the Socket.IO adapter open their own connections (later phases).
 */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  readonly client: Redis;

  constructor(@Inject(API_ENV) env: ApiEnv) {
    this.client = new Redis(env.REDIS_URL, {
      lazyConnect: false,
      maxRetriesPerRequest: 2,
      enableAutoPipelining: true,
    });
    this.client.on('error', (error: Error) => this.logger.warn(`Redis error: ${error.message}`));
  }

  async ping(): Promise<void> {
    const reply = await this.client.ping();
    if (reply !== 'PONG') throw new Error(`Unexpected PING reply: ${reply}`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit();
  }
}
