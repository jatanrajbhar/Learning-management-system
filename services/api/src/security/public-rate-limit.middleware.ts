import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { clientInfo } from '../common/http.js';
import { RateLimitService } from './rate-limit.service.js';

/** Generous: SITE's own server-side rebuilds of every page stay far below it. */
export const PUBLIC_READS_PER_MINUTE = 600;

/**
 * A per-IP ceiling on the public catalogue reads (courses, faculty, FAQs, legal pages, photos),
 * which need no sign-in. Writes and look-ups that could be abused (enquiries, coupon checks,
 * certificate verification, every auth step) have their own, much tighter limits.
 */
@Injectable()
export class PublicRateLimitMiddleware implements NestMiddleware {
  constructor(private readonly limits: RateLimitService) {}

  async use(req: Request, res: Response, next: NextFunction): Promise<void> {
    const result = await this.limits.hit(
      `rl:public:ip:${clientInfo(req).ip}`,
      PUBLIC_READS_PER_MINUTE,
      60,
    );
    if (result.allowed) return next();
    res.setHeader('Retry-After', String(result.retryAfterSeconds));
    res.status(429).json({
      statusCode: 429,
      code: 'rate_limited',
      message: 'Too many requests. Please wait a moment and try again.',
    });
  }
}
