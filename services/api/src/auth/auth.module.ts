import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { StudentAuthGuard } from './student-auth.guard.js';
import { StudentSessionService } from './student-session.service.js';

@Module({
  controllers: [AuthController],
  providers: [AuthService, StudentSessionService, StudentAuthGuard],
  exports: [StudentSessionService, StudentAuthGuard],
})
export class AuthModule {}
