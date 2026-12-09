import { Inject, Injectable } from '@nestjs/common';
import type { ApiEnv } from '@codeforge/validation';
import { SecretBox } from '../common/crypto.js';
import { API_ENV } from '../config/env.js';

/** Injectable AES-256-GCM box keyed by ENCRYPTION_KEY. */
@Injectable()
export class SecretBoxProvider extends SecretBox {
  constructor(@Inject(API_ENV) env: ApiEnv) {
    super(env.ENCRYPTION_KEY);
  }
}
