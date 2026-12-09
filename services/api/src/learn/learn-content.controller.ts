import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { heartbeatSchema, quizAnswerSchema } from '@codeforge/validation';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { StudentAuthGuard } from '../auth/student-auth.guard.js';
import { ApiError } from '../common/api-error.js';
import { Clock } from '../common/clock.js';
import { CurrentStudent, type StudentAuth } from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { EntitlementService } from '../commerce/entitlement.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { RateLimitService } from '../security/rate-limit.service.js';
import { StorageService } from '../storage/storage.service.js';
import {
  ContentAccess,
  ContentAccessGuard,
  OutlineOnly,
  type ContentRequest,
} from './content-access.guard.js';
import { LearnService } from './learn.service.js';
import { stampPdf } from './pdf-stamp.js';
import { ProgressService } from './progress.service.js';
import { QuizService } from './quiz.service.js';

const PUBLISHED = { status: 'PUBLISHED' as const };
const courseOf = (req: ContentRequest) => req.contentCourseId!;

/**
 * Course content for students (SPEC §2.2–2.6). Every route declares its access rule: outline
 * routes are open to any signed-in student; everything else requires an active entitlement for
 * the item's course (ContentAccessGuard) and, for sub-chapters, that it is unlocked.
 */
@Controller('learn')
@UseGuards(StudentAuthGuard, ContentAccessGuard)
export class LearnContentController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementService,
    private readonly storage: StorageService,
    private readonly learn: LearnService,
    private readonly progress: ProgressService,
    private readonly quizzes: QuizService,
    private readonly rateLimits: RateLimitService,
    private readonly clock: Clock,
  ) {}

  // ---- Outline (no subscription needed) ----------------------------------

  @Get('courses')
  @OutlineOnly()
  async courses(@CurrentStudent() auth: StudentAuth) {
    const [courses, access] = await Promise.all([
      this.prisma.course.findMany({
        where: PUBLISHED,
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          slug: true,
          title: true,
          subtitle: true,
          pricePaise: true,
          validityDays: true,
        },
      }),
      this.entitlements.activeCourses(auth.user.id),
    ]);
    return {
      courses: courses.map(({ id, ...c }) => ({
        ...c,
        access: this.learn.accessState(access.get(id) ?? null),
      })),
    };
  }

  @Get('courses/:slug')
  @OutlineOnly()
  course(@Param('slug') slug: string, @CurrentStudent() auth: StudentAuth) {
    return this.learn.courseOutline(auth.user, slug);
  }

  @Get('dashboard')
  @OutlineOnly()
  dashboard(@CurrentStudent() auth: StudentAuth) {
    return this.learn.dashboard(auth.user);
  }

  // ---- Sub-chapter page ------------------------------------------------------

  @Get('sub-chapters/:id')
  @ContentAccess('subChapter')
  subChapter(
    @Param('id') id: string,
    @CurrentStudent() auth: StudentAuth,
    @Req() req: ContentRequest,
  ) {
    return this.learn.subChapterView(auth.user, id, courseOf(req));
  }

  // ---- Video ------------------------------------------------------------------

  @Post('sub-chapters/:id/playback')
  @ContentAccess('subChapter')
  @HttpCode(201)
  async startPlayback(
    @Param('id') id: string,
    @CurrentStudent() auth: StudentAuth,
    @Req() req: ContentRequest,
  ) {
    await this.rateLimits.enforce(`rl:playback:${auth.user.id}`, 30, 10 * 60);
    return this.progress.startSession(auth.user, id, courseOf(req), req.headers['user-agent']);
  }

  /** Every 10 seconds while the player is open (SPEC §2.5). */
  @Post('watch-sessions/:id/heartbeat')
  @ContentAccess('watchSession')
  @HttpCode(200)
  async heartbeat(
    @Param('id') id: string,
    @Body(new ZodPipe(heartbeatSchema)) body: z.output<typeof heartbeatSchema>,
    @CurrentStudent() auth: StudentAuth,
  ) {
    await this.rateLimits.enforce(`rl:heartbeat:${auth.user.id}`, 40, 60);
    return this.progress.heartbeat(auth.user.id, id, body);
  }

  /** Sent with navigator.sendBeacon when the page closes. */
  @Post('watch-sessions/:id/end')
  @ContentAccess('watchSession')
  @HttpCode(204)
  async endPlayback(@Param('id') id: string, @CurrentStudent() auth: StudentAuth) {
    await this.progress.endSession(auth.user.id, id);
  }

  /** Development videos only: the MP4 from private storage, with byte ranges for seeking. */
  @Get('watch-sessions/:id/stream')
  @ContentAccess('watchSession')
  async stream(
    @Param('id') id: string,
    @CurrentStudent() auth: StudentAuth,
    @Headers('range') range: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const key = await this.progress.sessionVideoKey(auth.user.id, id);
    const safeRange = range && /^bytes=\d*-\d*$/.test(range) ? range : undefined;
    const file = await this.storage.getRange(key, safeRange);
    res.status(file.contentRange ? 206 : 200);
    res.setHeader('Content-Type', file.contentType ?? 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    if (file.contentRange) res.setHeader('Content-Range', file.contentRange);
    if (file.length !== undefined) res.setHeader('Content-Length', String(file.length));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', 'inline');
    return new StreamableFile(file.body);
  }

  // ---- Test -------------------------------------------------------------------

  @Post('sub-chapters/:id/quiz')
  @ContentAccess('subChapter')
  @HttpCode(200)
  async startQuiz(
    @Param('id') id: string,
    @CurrentStudent() auth: StudentAuth,
    @Req() req: ContentRequest,
  ) {
    await this.rateLimits.enforce(`rl:quiz-start:${auth.user.id}`, 30, 10 * 60);
    return this.quizzes.start(auth.user, id, courseOf(req));
  }

  @Post('quiz-attempts/:id/answers')
  @ContentAccess('quizAttempt')
  @HttpCode(200)
  answer(
    @Param('id') id: string,
    @Body(new ZodPipe(quizAnswerSchema)) body: z.output<typeof quizAnswerSchema>,
    @CurrentStudent() auth: StudentAuth,
  ) {
    return this.quizzes.answer(auth.user, id, body);
  }

  // ---- Study PDFs ---------------------------------------------------------------

  /** Stamped with the student's name, email and date on every page (SPEC §2.4, D8). */
  @Get('resources/:id/file')
  @ContentAccess('resource')
  async resourceFile(
    @Param('id') id: string,
    @CurrentStudent() auth: StudentAuth,
    @Req() req: ContentRequest & Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const resource = await this.prisma.resource.findUniqueOrThrow({ where: { id } });
    await this.progress.assertOpen(auth.user.id, resource.subChapterId, courseOf(req));
    await this.rateLimits.enforce(`rl:pdf:${auth.user.id}`, 60, 10 * 60);
    let stamped: Uint8Array;
    try {
      stamped = await stampPdf(await this.storage.getBuffer(resource.fileKey), {
        name: auth.user.fullName,
        email: auth.user.email,
        date: new Date(this.clock.now()),
      });
    } catch {
      throw ApiError.conflict(
        'pdf_unreadable',
        'This PDF could not be prepared. Please tell us so we can replace it.',
      );
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Length', String(stamped.length));
    return new StreamableFile(Buffer.from(stamped));
  }
}
