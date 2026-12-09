import { Module } from '@nestjs/common';
import { AdminAuthController } from './admin-auth.controller.js';
import { AdminAuthGuard } from './admin-auth.guard.js';
import { AdminAuthService } from './admin-auth.service.js';
import { AdminSessionService } from './admin-session.service.js';

@Module({
  controllers: [AdminAuthController],
  providers: [AdminAuthService, AdminSessionService, AdminAuthGuard],
  exports: [AdminSessionService, AdminAuthGuard],
})
export class AdminAuthModule {}
