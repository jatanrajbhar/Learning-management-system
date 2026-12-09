import { Global, Module } from '@nestjs/common';
import { PasswordService } from './password.service.js';
import { RateLimitService } from './rate-limit.service.js';
import { SecretBoxProvider } from './secret-box.provider.js';
import { TurnstileService } from './turnstile.service.js';

@Global()
@Module({
  providers: [PasswordService, RateLimitService, TurnstileService, SecretBoxProvider],
  exports: [PasswordService, RateLimitService, TurnstileService, SecretBoxProvider],
})
export class SecurityModule {}
