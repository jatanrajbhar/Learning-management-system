import type { NextFunction, Request, Response } from 'express';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { ApiEnv } from '@codeforge/validation';
import { RedisIoAdapter } from './live/redis-io.adapter.js';

/** Shared by main.ts and the integration tests so both run the same HTTP setup. */
export function configureApp(app: NestExpressApplication, env: ApiEnv): void {
  // Real client IP for rate limits and audit logs, behind the Next.js proxy / load balancer.
  app.set('trust proxy', env.TRUST_PROXY_HOPS);
  app.disable('x-powered-by');
  // Security headers (SPEC §4). The API serves JSON and files, never pages, so its CSP blocks
  // everything; a handler that sets its own Cache-Control (public pages, PDFs) overrides no-store.
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    if (env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
    }
    // Personal data must not sit in shared caches. Public catalogue data opts back in.
    if (!req.path.startsWith('/v1/public') && req.path !== '/health') {
      res.setHeader('Cache-Control', 'private, no-store');
    }
    next();
  });
  // Small bodies only; file uploads get their own endpoints and limits later.
  // LiveKit sends its webhooks as application/webhook+json.
  app.useBodyParser('json', {
    limit: '100kb',
    type: ['application/json', 'application/webhook+json'],
  });
  app.useBodyParser('urlencoded', { extended: false, limit: '100kb' });

  // Versioned REST API under /v1; /health stays unversioned for load balancers.
  app.setGlobalPrefix('v1', { exclude: ['health'] });
  // Only the SITE calls the API cross-origin; LEARN and ADMIN go through their own /api proxy.
  app.enableCors({ origin: env.CORS_ORIGINS, credentials: true });
  app.enableShutdownHooks();
}

/** Socket.IO (live chat) over the Redis adapter. Called before app.init() / listen(). */
export async function configureWebSockets(app: NestExpressApplication, env: ApiEnv): Promise<void> {
  const adapter = new RedisIoAdapter(app, env);
  await adapter.connect();
  app.useWebSocketAdapter(adapter);
}
