import { Module } from '@nestjs/common';
import { AdminAuthModule } from '../admin-auth/admin-auth.module.js';
import { AdminModule } from '../admin/admin.module.js';
import { AuthModule } from '../auth/auth.module.js';
import {
  AdminDataRequestsController,
  StudentDataRequestsController,
} from './privacy.controllers.js';
import { PrivacyService } from './privacy.service.js';

/** DPDP data export and account deletion (SPEC §4). */
@Module({
  imports: [AuthModule, AdminAuthModule, AdminModule],
  controllers: [StudentDataRequestsController, AdminDataRequestsController],
  providers: [PrivacyService],
})
export class PrivacyModule {}
