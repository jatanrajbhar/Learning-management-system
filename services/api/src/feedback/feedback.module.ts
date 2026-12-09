import { Module } from '@nestjs/common';
import { AdminAuthModule } from '../admin-auth/admin-auth.module.js';
import { AdminFeedbackController } from '../admin/feedback/admin-feedback.controller.js';
import { AuditService } from '../admin/audit.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { LearnFeedbackController } from './learn-feedback.controller.js';

/** Student feedback: LEARN "Give feedback" → ADMIN feedback inbox. */
@Module({
  imports: [AuthModule, AdminAuthModule],
  controllers: [LearnFeedbackController, AdminFeedbackController],
  providers: [AuditService],
})
export class FeedbackModule {}
