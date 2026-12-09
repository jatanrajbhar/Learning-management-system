import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  confirmNameSchema,
  displayName,
  leaderboardQuerySchema,
  nicknameSchema,
  type ApiEnv,
} from '@codeforge/validation';
import type { Response } from 'express';
import type { z } from 'zod';
import { uuidParam } from '../admin/common/params.js';
import { StudentAuthGuard } from '../auth/student-auth.guard.js';
import { CertificateService } from '../certificates/certificate.service.js';
import { ApiError } from '../common/api-error.js';
import { CurrentStudent, type StudentAuth } from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { pdfResponse } from '../commerce/pdf-response.js';
import { API_ENV } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { LeaderboardService } from '../leaderboard/leaderboard.service.js';
import { ReferralService } from '../referrals/referral.service.js';
import { StorageService } from '../storage/storage.service.js';

/** Leaderboard, certificates, referrals and the student's public name (SPEC §2.7, §2.10, §2.11). */
@Controller('learn')
@UseGuards(StudentAuthGuard)
export class LearnEngagementController {
  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly leaderboard: LeaderboardService,
    private readonly certificates: CertificateService,
    private readonly referrals: ReferralService,
    private readonly storage: StorageService,
  ) {}

  // ---- Leaderboard --------------------------------------------------------------

  @Get('leaderboard')
  async board(
    @Query(new ZodPipe(leaderboardQuerySchema)) q: z.output<typeof leaderboardQuerySchema>,
    @CurrentStudent() auth: StudentAuth,
  ) {
    const course = await this.prisma.course.findFirst({
      where: { slug: q.course, status: 'PUBLISHED' },
      select: { id: true, slug: true, title: true },
    });
    if (!course) throw new ApiError(404, 'not_found', 'That course was not found.');
    return { course, ...(await this.leaderboard.read(course.id, q.period, auth.user.id)) };
  }

  /** How the student appears on the leaderboard and in live chat. */
  @Patch('profile')
  async profile(
    @Body(new ZodPipe(nicknameSchema)) body: z.output<typeof nicknameSchema>,
    @CurrentStudent() auth: StudentAuth,
  ) {
    const user = await this.prisma.user.update({
      where: { id: auth.user.id },
      data: { nickname: body.nickname },
    });
    return { nickname: user.nickname, shownAs: displayName(user.fullName, user.nickname) };
  }

  // ---- Certificates ---------------------------------------------------------------

  @Get('certificates')
  async certificateList(@CurrentStudent() auth: StudentAuth) {
    const [mine, courses] = await Promise.all([
      this.prisma.certificate.findMany({
        where: { userId: auth.user.id },
        orderBy: { issuedAt: 'desc' },
        include: { course: { select: { title: true, slug: true } } },
      }),
      this.prisma.course.findMany({
        where: { status: 'PUBLISHED' },
        select: { id: true, title: true },
      }),
    ]);
    // Courses finished but waiting for the student to confirm their name.
    const pending: { courseId: string; title: string }[] = [];
    if (!auth.user.nameLockedAt) {
      for (const c of courses) {
        if (mine.some((m) => m.courseId === c.id && !m.revokedAt)) continue;
        if (await this.certificates.completedAt(auth.user.id, c.id))
          pending.push({ courseId: c.id, title: c.title });
      }
    }
    return {
      fullName: auth.user.fullName,
      nameConfirmed: Boolean(auth.user.nameLockedAt),
      pending,
      certificates: mine.map((c) => ({
        id: c.id,
        number: c.certificateNumber,
        course: c.course,
        name: c.nameOnCertificate,
        completedAt: c.completedAt,
        issuedAt: c.issuedAt,
        revoked: Boolean(c.revokedAt),
        verifyUrl: `${this.env.SITE_URL}/verify/${c.verificationId}`,
      })),
    };
  }

  @Post('certificates/confirm-name')
  @HttpCode(200)
  confirmName(
    @Body(new ZodPipe(confirmNameSchema)) body: z.output<typeof confirmNameSchema>,
    @CurrentStudent() auth: StudentAuth,
  ) {
    return this.certificates.confirmName(auth.user.id, body.fullName);
  }

  /** Downloadable even after access ends (plan decision D5); never once revoked. */
  @Get('certificates/:id/pdf')
  async certificatePdf(
    @Param('id', uuidParam) id: string,
    @CurrentStudent() auth: StudentAuth,
    @Res({ passthrough: true }) res: Response,
  ) {
    const c = await this.prisma.certificate.findFirst({ where: { id, userId: auth.user.id } });
    if (!c) throw new ApiError(404, 'not_found', 'That certificate was not found.');
    if (c.revokedAt) throw new ApiError(410, 'revoked', 'This certificate has been revoked.');
    return pdfResponse(this.storage, res, await this.certificates.pdf(id));
  }

  // ---- Referrals ------------------------------------------------------------------

  @Get('referrals')
  async referralPage(@CurrentStudent() auth: StudentAuth) {
    const data = await this.referrals.forStudent(auth.user.id, this.env.LEARN_URL);
    return {
      code: data.code,
      link: data.link,
      counts: {
        registered: data.referrals.length,
        subscribed: data.referrals.filter((r) => r.status === 'SUBSCRIBED').length,
      },
      referrals: data.referrals.map((r) => ({
        name: displayName(r.referee.fullName, r.referee.nickname),
        status: r.status,
        joinedAt: r.createdAt,
        subscribedAt: r.subscribedAt,
      })),
      rewards: data.rewards.map((w) => ({
        id: w.id,
        rule: w.rule.name,
        type: w.rule.rewardType,
        status: w.status,
        details: w.details,
        issuedAt: w.issuedAt,
      })),
    };
  }
}
