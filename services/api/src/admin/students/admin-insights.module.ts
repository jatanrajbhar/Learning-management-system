import { Module } from '@nestjs/common';
import { AdminAuthModule } from '../../admin-auth/admin-auth.module.js';
import { AuthModule } from '../../auth/auth.module.js';
import { LearnModule } from '../../learn/learn.module.js';
import { AdminModule } from '../admin.module.js';
import { AdminAnalyticsController } from '../analytics/admin-analytics.controller.js';
import { AdminAnalyticsService } from '../analytics/admin-analytics.service.js';
import { AdminStudentsController } from './admin-students.controller.js';
import { AdminStudentsService } from './admin-students.service.js';

/** ADMIN students (profile and actions) and analytics (SPEC §3). */
@Module({
  imports: [AuthModule, LearnModule, AdminAuthModule, AdminModule],
  controllers: [AdminStudentsController, AdminAnalyticsController],
  providers: [AdminStudentsService, AdminAnalyticsService],
})
export class AdminInsightsModule {}
