import { Module } from '@nestjs/common';
import { AdminAuthModule } from '../admin-auth/admin-auth.module.js';
import { AdminModule } from '../admin/admin.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AdminEngagementController } from './admin-engagement.controller.js';
import { LearnEngagementController } from './learn-engagement.controller.js';

/** HTTP routes for certificates, leaderboard and referrals; the services live in EngagementModule. */
@Module({
  imports: [AuthModule, AdminAuthModule, AdminModule],
  controllers: [LearnEngagementController, AdminEngagementController],
})
export class EngagementControllersModule {}
