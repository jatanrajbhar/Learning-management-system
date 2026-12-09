import {
  Inject,
  Injectable,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ApiEnv } from '@codeforge/validation';
import type { Request } from 'express';
import { API_ENV } from '../config/env.js';
import { ApiError } from './api-error.js';

const SKIP_CSRF = 'codeforge:skip-csrf';

/** For server-to-server endpoints authenticated another way (e.g. signed webhooks). */
export const SkipCsrf = () => SetMetadata(SKIP_CSRF, true);

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Cookie-authenticated, state-changing requests must come from one of our own origins.
 * Combined with SameSite=Lax cookies this blocks cross-site request forgery without tokens.
 * Requests with no Origin header are allowed only when the browser marks them same-origin
 * or when no cookie is present (non-browser clients cannot ride a user's session).
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  private readonly allowed: Set<string>;

  constructor(
    private readonly reflector: Reflector,
    @Inject(API_ENV) env: ApiEnv,
  ) {
    this.allowed = new Set(env.CORS_ORIGINS);
  }

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_CSRF, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skip) return true;

    const req = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(req.method)) return true;

    const origin = req.headers.origin;
    if (origin) {
      if (this.allowed.has(origin)) return true;
      throw ApiError.forbidden('csrf_rejected', 'This request was blocked for your security.');
    }
    const fetchSite = req.headers['sec-fetch-site'];
    if (fetchSite === 'same-origin' || fetchSite === 'none') return true;
    if (!req.headers.cookie) return true;
    throw ApiError.forbidden('csrf_rejected', 'This request was blocked for your security.');
  }
}
