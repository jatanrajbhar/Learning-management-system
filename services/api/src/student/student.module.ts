import { Module } from '@nestjs/common';
import { AdminAuthModule } from '../admin-auth/admin-auth.module.js';
import { AuditService } from '../admin/audit.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { LearnModule } from '../learn/learn.module.js';
import { AdminDoubtsController } from './admin-doubts.controller.js';
import { StudentAccountController } from './student-account.controller.js';
import { StudentDoubtsController } from './student-doubts.controller.js';
import { StudentNotesController } from './student-notes.controller.js';

/** Student extras: profile, announcements, progress, lecture notes and questions to the faculty. */
@Module({
  imports: [AuthModule, AdminAuthModule, LearnModule],
  controllers: [
    StudentAccountController,
    StudentNotesController,
    StudentDoubtsController,
    AdminDoubtsController,
  ],
  providers: [AuditService],
})
export class StudentModule {}
