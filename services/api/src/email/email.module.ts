import { Global, Module } from '@nestjs/common';
import type { ApiEnv } from '@codeforge/validation';
import { API_ENV } from '../config/env.js';
import { createEmailProvider, EMAIL_PROVIDER } from './email.provider.js';
import { EmailService } from './email.service.js';

@Global()
@Module({
  providers: [
    {
      provide: EMAIL_PROVIDER,
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => createEmailProvider(env),
    },
    EmailService,
  ],
  exports: [EmailService, EMAIL_PROVIDER],
})
export class EmailModule {}
