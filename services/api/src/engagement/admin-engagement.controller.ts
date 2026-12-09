import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Prisma } from '@codeforge/db';
import {
  confirmNameSchema,
  displayName,
  referralRuleEnableSchema,
  referralRuleSchema,
  revokeCertificateSchema,
  uuidSchema,
} from '@codeforge/validation';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AdminAuthGuard, RequirePermissions } from '../admin-auth/admin-auth.guard.js';
import { AuditService } from '../admin/audit.service.js';
import { uuidParam } from '../admin/common/params.js';
import { renderCertificate } from '../certificates/certificate-pdf.js';
import { CertificateService } from '../certificates/certificate.service.js';
import { ApiError } from '../common/api-error.js';
import { istStamp, sendCsv } from '../common/csv.js';
import { CurrentAdmin, type AdminAuth } from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { pdfResponse } from '../commerce/pdf-response.js';
import { PrismaService } from '../database/prisma.service.js';
import { LeaderboardService } from '../leaderboard/leaderboard.service.js';
import { ReferralService } from '../referrals/referral.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { sniffFileType, StorageService } from '../storage/storage.service.js';

const IMAGE_MAX_BYTES = 1024 * 1024;
const PAGE = 50;
type UploadedImage = { buffer: Buffer; size: number };

const boardQuery = z.object({
  courseId: uuidSchema.optional(),
  period: z.enum(['all', 'month']).default('all'),
});
const listQuery = z.object({
  q: z.string().trim().max(120).optional(),
  status: z.string().trim().max(20).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
const exclusionSchema = z.object({ excluded: z.boolean() });
const reissueSchema = z.object({ fullName: confirmNameSchema.shape.fullName.optional() });

/** ADMIN: leaderboard, certificates and referrals (SPEC §3). */
@Controller('admin')
@UseGuards(AdminAuthGuard)
export class AdminEngagementController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly leaderboard: LeaderboardService,
    private readonly certificates: CertificateService,
    private readonly referrals: ReferralService,
    private readonly settings: SettingsService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  // ---- Leaderboard --------------------------------------------------------------------------

  @Get('leaderboard')
  @RequirePermissions('students.read')
  async board(@Query(new ZodPipe(boardQuery)) q: z.output<typeof boardQuery>) {
    const courses = await this.prisma.course.findMany({
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, title: true },
    });
    const courseId = q.courseId ?? courses[0]?.id;
    if (!courseId || !courses.some((c) => c.id === courseId)) {
      throw new ApiError(404, 'not_found', 'That course was not found.');
    }
    const [board, excluded] = await Promise.all([
      this.leaderboard.read(courseId, q.period, null, true),
      this.prisma.user.findMany({
        where: { leaderboardExcluded: true },
        select: { id: true, fullName: true, email: true },
      }),
    ]);
    // Staff also need to know who each row is.
    const emails = await this.prisma.user.findMany({
      where: {
        id: {
          in: board.top
            .map((r) => (r as { userId?: string }).userId)
            .filter((x): x is string => Boolean(x)),
        },
      },
      select: { id: true, email: true, fullName: true },
    });
    return { ...board, courseId, courses, excluded, people: emails };
  }

  /** The whole ranking (not only the top 50), with who each row is. */
  @Get('leaderboard/export')
  @RequirePermissions('students.read')
  async boardExport(
    @Query(new ZodPipe(boardQuery)) q: z.output<typeof boardQuery>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const course = q.courseId
      ? await this.prisma.course.findUnique({
          where: { id: q.courseId },
          select: { id: true, title: true },
        })
      : await this.prisma.course.findFirst({
          orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
          select: { id: true, title: true },
        });
    if (!course) throw new ApiError(404, 'not_found', 'That course was not found.');
    const period = q.period === 'all' ? 'all' : this.leaderboard.currentMonth();
    const ranked = await this.leaderboard.compute(course.id, period);
    const users = await this.prisma.user.findMany({
      where: { id: { in: ranked.map((r) => r.userId) } },
      select: { id: true, fullName: true, nickname: true, email: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    return sendCsv(
      res,
      `leaderboard-${period}`,
      [
        'Course',
        'Period',
        'Rank',
        'Shown as',
        'Name',
        'Email',
        'Points',
        'Questions answered',
        'Accuracy %',
        'Sub-chapters completed',
        'Score reached (IST)',
      ],
      ranked.map((r) => {
        const u = byId.get(r.userId);
        return [
          course.title,
          period === 'all' ? 'All time' : period,
          r.rank,
          u ? displayName(u.fullName, u.nickname) : '',
          u?.fullName ?? '',
          u?.email ?? '',
          r.points,
          r.attempts * 3,
          Math.round(r.accuracy * 1000) / 10,
          r.completed,
          istStamp(r.reachedAt),
        ];
      }),
    );
  }

  @Post('leaderboard/rebuild')
  @RequirePermissions('students.write')
  @HttpCode(200)
  async rebuild(@CurrentAdmin() auth: AdminAuth, @Req() req: Request) {
    const result = await this.leaderboard.rebuildAll();
    await this.audit.record(auth, req, {
      action: 'leaderboard.rebuild',
      entityType: 'Leaderboard',
      after: result,
    });
    return result;
  }

  @Post('students/:id/leaderboard-exclusion')
  @RequirePermissions('students.write')
  @HttpCode(200)
  async exclude(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(exclusionSchema)) body: z.output<typeof exclusionSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const user = await this.prisma.user.update({
      where: { id },
      data: { leaderboardExcluded: body.excluded },
    });
    await this.leaderboard.rebuildAll();
    await this.audit.record(auth, req, {
      action: 'leaderboard.exclusion',
      entityType: 'User',
      entityId: id,
      after: body,
    });
    return { id: user.id, excluded: user.leaderboardExcluded };
  }

  // ---- Certificates ---------------------------------------------------------------------------

  @Get('certificates/export')
  @RequirePermissions('students.read')
  async certificateExport(
    @Query(new ZodPipe(listQuery)) q: z.output<typeof listQuery>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const rows = await this.prisma.certificate.findMany({
      where: this.certificateWhere(q),
      orderBy: { issuedAt: 'desc' },
      take: 50_000,
      include: {
        user: { select: { email: true } },
        course: { select: { title: true } },
        revokedBy: { select: { fullName: true } },
      },
    });
    return sendCsv(
      res,
      'certificates',
      [
        'Number',
        'Name on certificate',
        'Email',
        'Course',
        'Completed (IST)',
        'Issued (IST)',
        'Status',
        'Revoked (IST)',
        'Revoked by',
        'Reason',
        'Verification id',
      ],
      rows.map((c) => [
        c.certificateNumber,
        c.nameOnCertificate,
        c.user.email,
        c.course.title,
        istStamp(c.completedAt),
        istStamp(c.issuedAt),
        c.revokedAt ? 'Revoked' : 'Valid',
        istStamp(c.revokedAt),
        c.revokedBy?.fullName ?? '',
        c.revokedReason ?? '',
        c.verificationId,
      ]),
    );
  }

  @Get('certificates')
  @RequirePermissions('students.read')
  async certificateList(@Query(new ZodPipe(listQuery)) q: z.output<typeof listQuery>) {
    const where = this.certificateWhere(q);
    const [rows, total] = await Promise.all([
      this.prisma.certificate.findMany({
        where,
        orderBy: { issuedAt: 'desc' },
        skip: (q.page - 1) * PAGE,
        take: PAGE,
        include: {
          user: { select: { id: true, email: true, fullName: true } },
          course: { select: { title: true } },
          revokedBy: { select: { fullName: true } },
        },
      }),
      this.prisma.certificate.count({ where }),
    ]);
    const [signatureKey, sealKey] = await Promise.all([
      this.settings.get<string>('certificate.signatureKey', ''),
      this.settings.get<string>('certificate.sealKey', ''),
    ]);
    return {
      certificates: rows,
      total,
      pageSize: PAGE,
      branding: { signature: Boolean(signatureKey), seal: Boolean(sealKey) },
    };
  }

  @Get('certificates/:id/pdf')
  @RequirePermissions('students.read')
  async certificatePdf(
    @Param('id', uuidParam) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!(await this.prisma.certificate.count({ where: { id } })))
      throw new ApiError(404, 'not_found', 'Not found.');
    return pdfResponse(this.storage, res, await this.certificates.pdf(id), 'inline');
  }

  @Post('certificates/:id/revoke')
  @RequirePermissions('students.write')
  @HttpCode(200)
  async revoke(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(revokeCertificateSchema)) body: z.output<typeof revokeCertificateSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const c = await this.certificates.revoke(auth.admin.id, id, body.reason);
    await this.audit.record(auth, req, {
      action: 'certificate.revoke',
      entityType: 'Certificate',
      entityId: id,
      after: body,
    });
    return { id: c.id, revokedAt: c.revokedAt };
  }

  /** Optionally correcting the student's name first (SPEC §3: "correct certificate name"). */
  @Post('certificates/:id/reissue')
  @RequirePermissions('students.write')
  @HttpCode(201)
  async reissue(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(reissueSchema)) body: z.output<typeof reissueSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const c = await this.certificates.reissue(auth.admin.id, id, body.fullName);
    await this.audit.record(auth, req, {
      action: 'certificate.reissue',
      entityType: 'Certificate',
      entityId: id,
      after: {
        newCertificateId: c.id,
        number: c.certificateNumber,
        correctedName: body.fullName ?? null,
      },
    });
    return { id: c.id, number: c.certificateNumber };
  }

  @Post('certificates/branding/:kind')
  @RequirePermissions('settings.write')
  @HttpCode(201)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: IMAGE_MAX_BYTES + 1, files: 1 } }))
  async branding(
    @Param('kind') kind: string,
    @UploadedFile() file: UploadedImage | undefined,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    if (kind !== 'signature' && kind !== 'seal') throw new ApiError(404, 'not_found', 'Not found.');
    if (!file)
      throw ApiError.badRequest('no_file', 'Choose an image.', { file: 'Choose an image.' });
    if (file.size > IMAGE_MAX_BYTES)
      throw ApiError.badRequest('file_too_large', 'Images can be up to 1 MB.', {
        file: 'Images can be up to 1 MB.',
      });
    const type = sniffFileType(file.buffer);
    if (type !== 'png' && type !== 'jpeg') {
      throw ApiError.badRequest(
        'not_an_image',
        'Use a PNG (transparent background works best) or JPEG.',
        { file: 'Use a PNG or JPEG.' },
      );
    }
    await this.certificates.setImage(kind, file.buffer, type);
    await this.audit.record(auth, req, {
      action: `certificate.${kind}.upload`,
      entityType: 'Setting',
    });
    return { ok: true };
  }

  /** What a certificate looks like with the current signature, seal and signatory. */
  @Get('certificates/preview.pdf')
  @RequirePermissions('settings.write')
  async preview(@Res({ passthrough: true }) res: Response) {
    const [signatureKey, sealKey, name, title] = await Promise.all([
      this.settings.get<string>('certificate.signatureKey', ''),
      this.settings.get<string>('certificate.sealKey', ''),
      this.settings.get<string>('certificate.signatoryName', ''),
      this.settings.get<string>('certificate.signatoryTitle', ''),
    ]);
    const img = (k: string) =>
      k ? this.storage.getBuffer(k).catch(() => null) : Promise.resolve(null);
    const real = (v: string) => (/\[|\(placeholder\)/i.test(v) ? '' : v);
    const bytes = await renderCertificate({
      number: 'CFA-0000-000000',
      name: 'Specimen Student Name',
      courseTitle: 'Full-Stack Web Development — Foundation',
      completedAt: new Date(),
      verifyUrl: 'https://webwrightacademy.com/verify/specimen',
      signatory: { name: real(name), title: real(title) },
      signature: await img(signatureKey),
      seal: await img(sealKey),
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="certificate-preview.pdf"');
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(Buffer.from(bytes));
  }

  // ---- Referrals -------------------------------------------------------------------------------

  @Get('referrals/export')
  @RequirePermissions('students.read')
  async referralExport(
    @Query(new ZodPipe(listQuery)) q: z.output<typeof listQuery>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const rows = await this.prisma.referral.findMany({
      where: this.referralWhere(q),
      orderBy: { createdAt: 'desc' },
      take: 50_000,
      include: {
        referrer: { select: { fullName: true, email: true } },
        referee: { select: { fullName: true, email: true } },
        qualifyingOrder: { select: { reference: true } },
        rewards: { include: { rule: { select: { name: true } } } },
      },
    });
    return sendCsv(
      res,
      'referrals',
      [
        'Code',
        'Referrer',
        'Referrer email',
        'New student',
        'New student email',
        'Registered (IST)',
        'Status',
        'Subscribed (IST)',
        'Qualifying order',
        'Flagged',
        'Flag reasons',
        'Rewards',
      ],
      rows.map((r) => [
        r.codeUsed,
        r.referrer.fullName,
        r.referrer.email,
        r.referee.fullName,
        r.referee.email,
        istStamp(r.createdAt),
        r.status,
        istStamp(r.subscribedAt),
        r.qualifyingOrder?.reference ?? '',
        r.flagged ? 'Yes' : 'No',
        r.flagReasons.join('; '),
        r.rewards.map((w) => `${w.rule.name} (${w.status})`).join('; '),
      ]),
    );
  }

  @Get('referrals')
  @RequirePermissions('students.read')
  async referralList(@Query(new ZodPipe(listQuery)) q: z.output<typeof listQuery>) {
    const where = this.referralWhere(q);
    const [rows, total, counts, flagged] = await Promise.all([
      this.prisma.referral.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * PAGE,
        take: PAGE,
        include: {
          referrer: { select: { id: true, fullName: true, email: true } },
          referee: { select: { id: true, fullName: true, email: true } },
          rewards: { include: { rule: { select: { name: true, rewardType: true } } } },
        },
      }),
      this.prisma.referral.count({ where }),
      this.prisma.referral.groupBy({ by: ['status'], _count: true }),
      this.prisma.referral.count({ where: { flagged: true } }),
    ]);
    const count = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
    const all = counts.reduce((s, c) => s + c._count, 0);
    return {
      referrals: rows,
      total,
      pageSize: PAGE,
      summary: {
        total: all,
        subscribed: count('SUBSCRIBED'),
        void: count('VOID'),
        flagged,
        conversion: all ? Math.round((count('SUBSCRIBED') / all) * 1000) / 10 : 0,
      },
    };
  }

  @Post('referrals/:id/void')
  @RequirePermissions('students.write')
  @HttpCode(200)
  async voidReferral(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await tx.referral.update({ where: { id }, data: { status: 'VOID' } });
      await tx.referralReward.updateMany({
        where: { referralId: id, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });
    });
    await this.audit.record(auth, req, {
      action: 'referral.void',
      entityType: 'Referral',
      entityId: id,
    });
    return { ok: true };
  }

  /** After review: the flag is cleared and any rewards held back are issued. */
  @Post('referrals/:id/clear-flag')
  @RequirePermissions('students.write')
  @HttpCode(200)
  async clearFlag(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.referral.update({
        where: { id },
        data: { flagged: false },
        include: {
          qualifyingOrder: { select: { courseId: true } },
          rewards: { where: { status: 'PENDING' }, include: { rule: true } },
        },
      });
      if (r.status === 'SUBSCRIBED' && r.qualifyingOrder) {
        for (const w of r.rewards)
          await this.referrals.issue(
            tx,
            w.id,
            w.rule,
            w.recipientUserId,
            r.qualifyingOrder.courseId,
          );
      }
    });
    await this.audit.record(auth, req, {
      action: 'referral.clear_flag',
      entityType: 'Referral',
      entityId: id,
    });
    return { ok: true };
  }

  @Get('referral-rules')
  @RequirePermissions('students.read')
  async rules() {
    const rules = await this.prisma.referralRewardRule.findMany({
      orderBy: { createdAt: 'asc' },
      include: { _count: { select: { rewards: true } } },
    });
    return { rules };
  }

  @Post('referral-rules')
  @RequirePermissions('settings.write')
  @HttpCode(201)
  async createRule(
    @Body(new ZodPipe(referralRuleSchema)) body: z.output<typeof referralRuleSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    // New rules always start disabled (SPEC §2.11): switching one on is a separate, deliberate step.
    const rule = await this.prisma.referralRewardRule.create({
      data: { ...this.ruleData(body), enabled: false },
    });
    await this.audit.record(auth, req, {
      action: 'referral_rule.create',
      entityType: 'ReferralRewardRule',
      entityId: rule.id,
      after: rule,
    });
    return rule;
  }

  @Patch('referral-rules/:id')
  @RequirePermissions('settings.write')
  async updateRule(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(referralRuleSchema)) body: z.output<typeof referralRuleSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.prisma.referralRewardRule.findUnique({ where: { id } });
    if (!before) throw new ApiError(404, 'not_found', 'That rule was not found.');
    const rule = await this.prisma.referralRewardRule.update({
      where: { id },
      data: this.ruleData(body),
    });
    await this.audit.record(auth, req, {
      action: 'referral_rule.update',
      entityType: 'ReferralRewardRule',
      entityId: id,
      before,
      after: rule,
    });
    return rule;
  }

  @Post('referral-rules/:id/enabled')
  @RequirePermissions('settings.write')
  @HttpCode(200)
  async enableRule(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(referralRuleEnableSchema)) body: z.output<typeof referralRuleEnableSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const rule = await this.prisma.referralRewardRule.update({
      where: { id },
      data: { enabled: body.enabled },
    });
    await this.audit.record(auth, req, {
      action: body.enabled ? 'referral_rule.enable' : 'referral_rule.disable',
      entityType: 'ReferralRewardRule',
      entityId: id,
    });
    return rule;
  }

  @Delete('referral-rules/:id')
  @RequirePermissions('settings.write')
  async deleteRule(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    if (await this.prisma.referralReward.count({ where: { ruleId: id } })) {
      throw ApiError.conflict(
        'rule_used',
        'This rule has given rewards; disable it instead of deleting it.',
      );
    }
    await this.prisma.referralRewardRule.delete({ where: { id } });
    await this.audit.record(auth, req, {
      action: 'referral_rule.delete',
      entityType: 'ReferralRewardRule',
      entityId: id,
    });
    return { ok: true };
  }

  /** E.g. a cashback paid by bank transfer, or a reward cancelled after review. */
  @Post('referral-rewards/:id/:action')
  @RequirePermissions('students.write')
  @HttpCode(200)
  async settleReward(
    @Param('id', uuidParam) id: string,
    @Param('action') action: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    if (action !== 'mark-issued' && action !== 'cancel')
      throw new ApiError(404, 'not_found', 'Not found.');
    const reward = await this.prisma.referralReward.findUnique({ where: { id } });
    if (!reward) throw new ApiError(404, 'not_found', 'That reward was not found.');
    if (reward.status !== 'PENDING')
      throw ApiError.conflict('not_pending', 'Only pending rewards can be changed.');
    const updated = await this.prisma.referralReward.update({
      where: { id },
      data:
        action === 'cancel' ? { status: 'CANCELLED' } : { status: 'ISSUED', issuedAt: new Date() },
    });
    await this.audit.record(auth, req, {
      action: `referral_reward.${action}`,
      entityType: 'ReferralReward',
      entityId: id,
    });
    return updated;
  }

  private ruleData(body: z.output<typeof referralRuleSchema>) {
    return {
      name: body.name,
      rewardType: body.rewardType,
      recipient: body.recipient,
      config: body.config as Prisma.InputJsonValue,
      validFrom: body.validFrom ? new Date(body.validFrom) : null,
      validUntil: body.validUntil ? new Date(body.validUntil) : null,
    };
  }

  private certificateWhere(q: z.output<typeof listQuery>): Prisma.CertificateWhereInput {
    return {
      ...(q.status === 'revoked'
        ? { revokedAt: { not: null } }
        : q.status === 'valid'
          ? { revokedAt: null }
          : {}),
      ...(q.q
        ? {
            OR: [
              { certificateNumber: { contains: q.q, mode: 'insensitive' } },
              { nameOnCertificate: { contains: q.q, mode: 'insensitive' } },
              { user: { email: { contains: q.q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
  }

  private referralWhere(q: z.output<typeof listQuery>): Prisma.ReferralWhereInput {
    return {
      ...(q.status === 'flagged'
        ? { flagged: true }
        : q.status && ['REGISTERED', 'SUBSCRIBED', 'VOID'].includes(q.status)
          ? { status: q.status as 'REGISTERED' | 'SUBSCRIBED' | 'VOID' }
          : {}),
      ...(q.q
        ? {
            OR: [
              { codeUsed: { contains: q.q.toUpperCase() } },
              { referrer: { email: { contains: q.q, mode: 'insensitive' } } },
              { referee: { email: { contains: q.q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
  }
}
