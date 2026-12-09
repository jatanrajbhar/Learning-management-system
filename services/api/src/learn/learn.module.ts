import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CommerceModule } from '../commerce/commerce.module.js';
import { ContentAccessGuard } from './content-access.guard.js';
import { LearnContentController } from './learn-content.controller.js';
import { LearnService } from './learn.service.js';
import { ProgressService } from './progress.service.js';
import { QuizService } from './quiz.service.js';

/** Student-facing course content, gated by entitlement (SPEC §2.2). */
@Module({
  imports: [AuthModule, CommerceModule],
  controllers: [LearnContentController],
  providers: [ContentAccessGuard, ProgressService, QuizService, LearnService],
  exports: [ProgressService],
})
export class LearnModule {}
