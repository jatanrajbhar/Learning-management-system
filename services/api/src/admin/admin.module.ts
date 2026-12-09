import { Module } from '@nestjs/common';
import { AdminAuthModule } from '../admin-auth/admin-auth.module.js';
import { CommerceModule } from '../commerce/commerce.module.js';
import { AuditService } from './audit.service.js';
import { AdminContentController } from './content/admin-content.controller.js';
import { AdminCouponsController } from './coupons/admin-coupons.controller.js';
import { AdminCoursesController } from './courses/admin-courses.controller.js';
import { AdminCoursesService } from './courses/admin-courses.service.js';
import { AdminEnquiriesController } from './enquiries/admin-enquiries.controller.js';
import { AdminFacultyController } from './faculty/admin-faculty.controller.js';
import { FacultyWorkloadService } from './faculty/faculty-workload.service.js';
import { AdminPaymentsController } from './payments/admin-payments.controller.js';
import { AdminSettingsController } from './settings/admin-settings.controller.js';
import { AdminUsersController } from './users/admin-users.controller.js';

/** ADMIN panel API (SPEC §3). Every route requires a signed-in staff session and a permission. */
@Module({
  imports: [AdminAuthModule, CommerceModule],
  controllers: [
    AdminCoursesController,
    AdminFacultyController,
    AdminCouponsController,
    AdminContentController,
    AdminEnquiriesController,
    AdminSettingsController,
    AdminUsersController,
    AdminPaymentsController,
  ],
  providers: [AuditService, AdminCoursesService, FacultyWorkloadService],
  exports: [AuditService],
})
export class AdminModule {}
