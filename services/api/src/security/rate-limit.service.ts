import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/api-error.js';
import { RedisService } from '../redis/redis.service.js';

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  retryAfterSeconds: number;
}

/**
 * Fixed-window counters in Redis. The window starts at the first hit and the counter expires
 * with it. Keys look like "rl:login:id:<email>".
 */
@Injectable()
export class RateLimitService {
  constructor(private readonly redis: RedisService) {}

  /** Count a hit and report whether it is within the limit. */
  async hit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const results = await this.redis.client
      .multi()
      .incr(key)
      .pexpire(key, windowSeconds * 1000, 'NX')
      .pttl(key)
      .exec();
    const count = Number(results?.[0]?.[1] ?? 0);
    const ttlMs = Number(results?.[2]?.[1] ?? windowSeconds * 1000);
    return {
      allowed: count <= limit,
      count,
      retryAfterSeconds: Math.max(1, Math.ceil(ttlMs / 1000)),
    };
  }

  /** Check without counting (e.g. "is this account locked by earlier failures?"). */
  async peek(key: string, limit: number): Promise<RateLimitResult> {
    const [count, ttlMs] = await Promise.all([
      this.redis.client.get(key),
      this.redis.client.pttl(key),
    ]);
    const n = Number(count ?? 0);
    return {
      allowed: n < limit,
      count: n,
      retryAfterSeconds: Math.max(1, Math.ceil(Math.max(ttlMs, 0) / 1000)),
    };
  }

  async reset(key: string): Promise<void> {
    await this.redis.client.del(key);
  }

  /** Count a hit and throw 429 when over the limit. */
  async enforce(
    key: string,
    limit: number,
    windowSeconds: number,
    message?: string,
  ): Promise<void> {
    const result = await this.hit(key, limit, windowSeconds);
    if (!result.allowed) throw ApiError.tooManyRequests(result.retryAfterSeconds, message);
  }
}
