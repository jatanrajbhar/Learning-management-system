import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ApiEnv } from '@codeforge/validation';
import { ApiError } from '../common/api-error.js';
import { API_ENV } from '../config/env.js';

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Cloudflare Turnstile verification for public forms (register, forgot password, contact). */
@Injectable()
export class TurnstileService {
  private readonly logger = new Logger(TurnstileService.name);
  private warned = false;

  constructor(@Inject(API_ENV) private readonly env: ApiEnv) {}

  /** Throws 400 when the challenge was not passed. */
  async assertHuman(token: string | undefined, ip: string): Promise<void> {
    const secret = this.env.TURNSTILE_SECRET_KEY;
    if (!secret) {
      // Production refuses to boot without a secret (assertProductionSafe), so this is dev only.
      if (!this.warned) {
        this.logger.warn(
          'TURNSTILE_SECRET_KEY not set — skipping human verification (development).',
        );
        this.warned = true;
      }
      return;
    }
    if (!token) throw this.failed();

    try {
      const body = new URLSearchParams({ secret, response: token, remoteip: ip });
      const res = await fetch(VERIFY_URL, {
        method: 'POST',
        body,
        signal: AbortSignal.timeout(5000),
      });
      const data = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
      if (data.success) return;
      this.logger.warn(`Turnstile rejected: ${(data['error-codes'] ?? []).join(', ')}`);
    } catch (error) {
      // Fail closed: if Cloudflare cannot be reached we do not skip the check.
      this.logger.error(
        `Turnstile verification error: ${error instanceof Error ? error.message : error}`,
      );
    }
    throw this.failed();
  }

  private failed() {
    return ApiError.badRequest(
      'human_check_failed',
      'We could not confirm you are not a bot. Please complete the check and try again.',
      { turnstileToken: 'Please complete the check.' },
    );
  }
}
