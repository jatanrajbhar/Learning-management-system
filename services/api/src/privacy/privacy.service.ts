import { Inject, Injectable, Logger } from '@nestjs/common';
import type { DataRequestType, Prisma } from '@codeforge/db';
import type { ApiEnv } from '@codeforge/validation';
import { randomBytes } from 'node:crypto';
import { StudentSessionService } from '../auth/student-session.service.js';
import { ApiError } from '../common/api-error.js';
import { Clock } from '../common/clock.js';
import { API_ENV } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { EmailService } from '../email/email.service.js';
import { LeaderboardService } from '../leaderboard/leaderboard.service.js';
import { PasswordService } from '../security/password.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { StorageService } from '../storage/storage.service.js';

/** How long a prepared export stays downloadable. */
export const EXPORT_DAYS = 7;
const DAY_MS = 86_400_000;
const LABEL: Record<DataRequestType, string> = {
  EXPORT: 'Download my data',
  DELETE: 'Delete my account',
};

/**
 * DPDP rights (SPEC §4): a student asks for a copy of their data or for their account to be
 * deleted; the request waits in the ADMIN queue, where staff prepare the export or carry out the
 * deletion. Plan decisions: invoices and payment records are kept for the GST retention period;
 * certificates stay verifiable after deletion (chosen by the academy, Phase 10).
 */
@Injectable()
export class PrivacyService {
  private readonly logger = new Logger(PrivacyService.name);

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly storage: StorageService,
    private readonly email: EmailService,
    private readonly sessions: StudentSessionService,
    private readonly passwords: PasswordService,
    private readonly leaderboard: LeaderboardService,
    private readonly settings: SettingsService,
  ) {}

  private now() {
    return new Date(this.clock.now());
  }

  // ---------------------------------------------------------------------------
  // Student side
  // ---------------------------------------------------------------------------

  async listForStudent(userId: string) {
    const rows = await this.prisma.dataRequest.findMany({
      where: { userId },
      orderBy: { requestedAt: 'desc' },
    });
    const now = this.now().getTime();
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      status: r.status,
      requestedAt: r.requestedAt,
      resolvedAt: r.resolvedAt,
      // The reason is shown to the student only when a request is turned down.
      reason: r.status === 'REJECTED' ? r.notes : null,
      downloadUntil:
        r.type === 'EXPORT' && r.status === 'COMPLETED' && r.exportFileKey && r.resolvedAt
          ? new Date(r.resolvedAt.getTime() + EXPORT_DAYS * DAY_MS)
          : null,
      canDownload: Boolean(
        r.type === 'EXPORT' &&
        r.status === 'COMPLETED' &&
        r.exportFileKey &&
        r.resolvedAt &&
        r.resolvedAt.getTime() + EXPORT_DAYS * DAY_MS > now,
      ),
    }));
  }

  /** One open request of each kind at a time. Deletion needs the password again. */
  async request(userId: string, type: DataRequestType, password?: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (type === 'DELETE') {
      if (!password || !(await this.passwords.verify(user.passwordHash, password))) {
        throw ApiError.badRequest('wrong_password', 'That password is not correct.', {
          password: 'That password is not correct.',
        });
      }
    }
    const open = await this.prisma.dataRequest.findFirst({
      where: { userId, type, status: { in: ['PENDING', 'IN_PROGRESS'] } },
    });
    if (open) {
      throw ApiError.conflict(
        'already_requested',
        'You already have a request of this kind in progress.',
      );
    }
    return this.prisma.dataRequest.create({ data: { userId, type } });
  }

  async cancel(userId: string, id: string) {
    const r = await this.prisma.dataRequest.findFirst({ where: { id, userId } });
    if (!r) throw new ApiError(404, 'not_found', 'That request was not found.');
    if (r.status !== 'PENDING')
      throw ApiError.conflict(
        'not_pending',
        'Only a request that has not been started can be cancelled.',
      );
    await this.prisma.dataRequest.update({
      where: { id },
      data: { status: 'REJECTED', notes: 'Cancelled by the student.', resolvedAt: this.now() },
    });
  }

  /** The export file, for its owner, while it is still available. */
  async download(userId: string, id: string) {
    const r = await this.prisma.dataRequest.findFirst({ where: { id, userId, type: 'EXPORT' } });
    if (!r || r.status !== 'COMPLETED' || !r.exportFileKey || !r.resolvedAt) {
      throw new ApiError(404, 'not_found', 'That export was not found.');
    }
    if (r.resolvedAt.getTime() + EXPORT_DAYS * DAY_MS <= this.now().getTime()) {
      throw new ApiError(410, 'expired', 'This download has expired. You can ask for a new copy.');
    }
    return {
      key: r.exportFileKey,
      filename: `codeforge-academy-data-${r.resolvedAt.toISOString().slice(0, 10)}.json`,
    };
  }

  // ---------------------------------------------------------------------------
  // ADMIN side
  // ---------------------------------------------------------------------------

  async list(status: string | undefined) {
    const where: Prisma.DataRequestWhereInput =
      status === 'open'
        ? { status: { in: ['PENDING', 'IN_PROGRESS'] } }
        : status && ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'REJECTED'].includes(status)
          ? { status: status as 'PENDING' }
          : {};
    const [rows, counts] = await Promise.all([
      this.prisma.dataRequest.findMany({
        where,
        orderBy: { requestedAt: 'desc' },
        take: 200,
        include: {
          user: { select: { id: true, fullName: true, email: true, status: true } },
          resolvedBy: { select: { fullName: true } },
        },
      }),
      this.prisma.dataRequest.groupBy({ by: ['status'], _count: true }),
    ]);
    return {
      requests: rows,
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
    };
  }

  private async open(id: string) {
    const r = await this.prisma.dataRequest.findUnique({ where: { id }, include: { user: true } });
    if (!r) throw new ApiError(404, 'not_found', 'That request was not found.');
    if (r.status !== 'PENDING' && r.status !== 'IN_PROGRESS') {
      throw ApiError.conflict('closed', 'This request has already been dealt with.');
    }
    return r;
  }

  /** Prepares the export, or deletes the account, and tells the student. */
  async complete(adminId: string, id: string) {
    const r = await this.open(id);
    await this.prisma.dataRequest.update({ where: { id }, data: { status: 'IN_PROGRESS' } });
    try {
      if (r.type === 'EXPORT') return await this.completeExport(adminId, r.id, r.user);
      return await this.completeDeletion(adminId, r.id, r.user);
    } catch (error) {
      // Leave it in the queue to try again.
      await this.prisma.dataRequest.update({ where: { id }, data: { status: 'PENDING' } });
      throw error;
    }
  }

  async reject(adminId: string, id: string, reason: string) {
    const r = await this.open(id);
    await this.prisma.dataRequest.update({
      where: { id },
      data: {
        status: 'REJECTED',
        notes: reason,
        resolvedAt: this.now(),
        resolvedByAdminId: adminId,
      },
    });
    const officer =
      (await this.settings.get<{ email?: string }>('company.grievanceOfficer', {})) ?? {};
    await this.email.send(r.user.email, 'data-request-rejected', {
      fullName: r.user.fullName,
      request: LABEL[r.type],
      reason,
      supportEmail: officer.email || this.env.EMAIL_FROM.replace(/^.*<|>$/g, ''),
    });
    return { type: r.type };
  }

  private async completeExport(
    adminId: string,
    requestId: string,
    user: { id: string; email: string; fullName: string },
  ) {
    const data = await this.exportData(user.id);
    const key = `data-exports/${user.id}/${requestId}.json`;
    await this.storage.put(
      key,
      Buffer.from(JSON.stringify(data, null, 2), 'utf8'),
      'application/json',
    );
    await this.prisma.dataRequest.update({
      where: { id: requestId },
      data: {
        status: 'COMPLETED',
        exportFileKey: key,
        resolvedAt: this.now(),
        resolvedByAdminId: adminId,
      },
    });
    await this.email.send(user.email, 'data-export-ready', {
      fullName: user.fullName,
      url: `${this.env.LEARN_URL}/account/privacy`,
      days: EXPORT_DAYS,
    });
    return { type: 'EXPORT' as const };
  }

  /**
   * Everything we hold about the student, readable by a person (SPEC §4 "download my data").
   * Secrets (password hash, token and session hashes) are never included.
   */
  async exportData(userId: string) {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        consents: {
          include: {
            documentVersion: { select: { version: true, document: { select: { slug: true } } } },
          },
        },
        entitlements: { include: { course: { select: { title: true } } } },
        orders: {
          include: {
            course: { select: { title: true } },
            invoice: { select: { invoiceNumber: true, issuedAt: true } },
            refunds: true,
          },
        },
        lessonProgress: { include: { subChapter: { select: { title: true } } } },
        quizAttempts: {
          include: {
            quiz: { select: { subChapter: { select: { title: true } } } },
            answers: {
              include: {
                question: { select: { prompt: true } },
                selectedOption: { select: { text: true } },
              },
            },
          },
        },
        certificates: { include: { course: { select: { title: true } } } },
        liveAttendance: { include: { liveClass: { select: { title: true } } } },
        chatMessages: {
          select: {
            body: true,
            createdAt: true,
            deletedAt: true,
            liveClass: { select: { title: true } },
          },
        },
        sessions: {
          select: {
            deviceLabel: true,
            userAgent: true,
            ipAddress: true,
            createdAt: true,
            lastSeenAt: true,
            revokedAt: true,
          },
        },
        loginEvents: {
          select: { outcome: true, ipAddress: true, userAgent: true, createdAt: true },
        },
        dataRequests: { select: { type: true, status: true, requestedAt: true, resolvedAt: true } },
        lessonNotes: {
          orderBy: { createdAt: 'asc' },
          select: {
            body: true,
            positionSec: true,
            createdAt: true,
            updatedAt: true,
            subChapter: { select: { title: true } },
          },
        },
        doubts: {
          orderBy: { createdAt: 'asc' },
          select: {
            subject: true,
            body: true,
            status: true,
            createdAt: true,
            course: { select: { title: true } },
            subChapter: { select: { title: true } },
            replies: {
              orderBy: { createdAt: 'asc' },
              select: { body: true, adminId: true, createdAt: true },
            },
          },
        },
        feedback: {
          orderBy: { createdAt: 'asc' },
          select: {
            category: true,
            rating: true,
            message: true,
            status: true,
            createdAt: true,
            course: { select: { title: true } },
          },
        },
      },
    });
    const [referredBy, referred] = await Promise.all([
      this.prisma.referral.findUnique({
        where: { refereeId: userId },
        select: { codeUsed: true, status: true, createdAt: true },
      }),
      this.prisma.referral.findMany({
        where: { referrerId: userId },
        select: {
          status: true,
          createdAt: true,
          subscribedAt: true,
          referee: { select: { fullName: true } },
        },
      }),
    ]);
    return {
      exportedAt: this.now().toISOString(),
      about:
        'A copy of the personal data Webwright Academy holds about you, prepared under the Digital Personal Data Protection Act, 2023.',
      profile: {
        fullName: u.fullName,
        email: u.email,
        emailVerifiedAt: u.emailVerifiedAt,
        mobile: u.mobile,
        stateCode: u.stateCode,
        profession: u.profession,
        nickname: u.nickname,
        referralCode: u.referralCode,
        nameConfirmedAt: u.nameLockedAt,
        registeredAt: u.createdAt,
        lastSignInAt: u.lastLoginAt,
      },
      consents: u.consents.map((c) => ({
        purpose: c.purpose,
        granted: c.granted,
        document: c.documentVersion
          ? `${c.documentVersion.document.slug} v${c.documentVersion.version}`
          : null,
        at: c.createdAt,
        ipAddress: c.ipAddress,
      })),
      access: u.entitlements.map((e) => ({
        course: e.course.title,
        source: e.source,
        from: e.validFrom,
        until: e.validUntil,
        revokedAt: e.revokedAt,
      })),
      orders: u.orders.map((o) => ({
        reference: o.reference,
        course: o.course.title,
        status: o.status,
        totalRupees: o.totalPaise / 100,
        paidAt: o.paidAt,
        invoice: o.invoice,
        refundsRupees: o.refunds
          .filter((r) => r.status === 'PROCESSED')
          .map((r) => r.amountPaise / 100),
        billing: { gstin: o.buyerGstin, legalName: o.buyerLegalName, address: o.buyerAddress },
      })),
      progress: u.lessonProgress.map((p) => ({
        subChapter: p.subChapter.title,
        watchedSeconds: p.watchedSeconds,
        videoCompletedAt: p.videoCompletedAt,
        testPassedAt: p.quizPassedAt,
        completedAt: p.completedAt,
      })),
      testAttempts: u.quizAttempts.map((a) => ({
        subChapter: a.quiz.subChapter.title,
        attempt: a.attemptNumber,
        score: `${a.correctCount}/3`,
        passed: a.passed,
        completedAt: a.completedAt,
        answers: a.answers.map((x) => ({
          question: x.question.prompt,
          answer: x.selectedOption?.text ?? null,
          correct: x.isCorrect,
        })),
      })),
      certificates: u.certificates.map((c) => ({
        number: c.certificateNumber,
        course: c.course.title,
        name: c.nameOnCertificate,
        issuedAt: c.issuedAt,
        revokedAt: c.revokedAt,
      })),
      referrals: {
        referredWithCode: referredBy,
        referred: referred.map((r) => ({
          name: r.referee.fullName,
          status: r.status,
          registeredAt: r.createdAt,
          subscribedAt: r.subscribedAt,
        })),
      },
      liveClasses: u.liveAttendance.map((a) => ({
        class: a.liveClass.title,
        joinedAt: a.joinedAt,
        leftAt: a.leftAt,
      })),
      chatMessages: u.chatMessages.map((m) => ({
        class: m.liveClass.title,
        message: m.body,
        at: m.createdAt,
        removedByModerator: Boolean(m.deletedAt),
      })),
      notes: u.lessonNotes.map((n) => ({
        lecture: n.subChapter.title,
        atSecond: n.positionSec,
        note: n.body,
        createdAt: n.createdAt,
        updatedAt: n.updatedAt,
      })),
      questions: u.doubts.map((d) => ({
        subject: d.subject,
        question: d.body,
        course: d.course?.title ?? null,
        lecture: d.subChapter?.title ?? null,
        status: d.status,
        askedAt: d.createdAt,
        // Staff names are not the student's personal data; only who wrote each message.
        replies: d.replies.map((r) => ({
          from: r.adminId ? 'Faculty' : 'You',
          message: r.body,
          at: r.createdAt,
        })),
      })),
      feedback: u.feedback.map((f) => ({
        category: f.category,
        rating: f.rating,
        message: f.message,
        course: f.course?.title ?? null,
        status: f.status,
        at: f.createdAt,
      })),
      sessions: u.sessions,
      signIns: u.loginEvents,
      dataRequests: u.dataRequests,
    };
  }

  /**
   * Deletes the account: personal data is erased or anonymised in one transaction. Kept, and
   * why: invoices, orders and refunds (GST law requires them for 72 months; the invoice holds its
   * own copy of the buyer's name); certificates (they stay verifiable, by the academy's choice);
   * consent records and this request (proof that consent and the deletion happened).
   */
  private async completeDeletion(
    adminId: string,
    requestId: string,
    user: { id: string; email: string; fullName: string },
  ) {
    const now = this.now();
    const certificates = await this.prisma.certificate.count({
      where: { userId: user.id, revokedAt: null },
    });
    await this.sessions.revokeAll(user.id, 'account_deleted');
    await this.prisma.$transaction(async (tx) => {
      const userId = user.id;
      await tx.authToken.deleteMany({ where: { userId } });
      await tx.userSession.deleteMany({ where: { userId } });
      await tx.loginEvent.deleteMany({ where: { userId } });
      await tx.watchSession.deleteMany({ where: { userId } });
      await tx.lessonProgress.deleteMany({ where: { userId } });
      await tx.quizAttempt.deleteMany({ where: { userId } });
      await tx.liveAttendance.deleteMany({ where: { userId } });
      // What the student wrote: private notes, questions to faculty (replies go with them), feedback.
      await tx.lessonNote.deleteMany({ where: { userId } });
      await tx.doubt.deleteMany({ where: { userId } });
      await tx.feedback.deleteMany({ where: { userId } });
      await tx.chatMessage.updateMany({
        where: { userId },
        data: { body: '[removed: account deleted]' },
      });
      await tx.consent.updateMany({
        where: { userId },
        data: { ipAddress: null, userAgent: null },
      });
      await tx.entitlement.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now, revokedReason: 'Account deleted at the student’s request' },
      });
      await tx.user.update({
        where: { id: userId },
        data: {
          status: 'DELETED',
          deletedAt: now,
          email: `deleted-${userId}@deleted.invalid`,
          fullName: 'Deleted student',
          nickname: null,
          mobile: '',
          emailVerifiedAt: null,
          // Nobody can sign in: a random hash that no password matches.
          passwordHash: `deleted:${randomBytes(32).toString('base64url')}`,
          leaderboardExcluded: true,
          blockedAt: null,
          blockedReason: null,
        },
      });
      await tx.dataRequest.update({
        where: { id: requestId },
        data: { status: 'COMPLETED', resolvedAt: now, resolvedByAdminId: adminId },
      });
    });
    // Earlier exports of this student's data are deleted with the account.
    const exports = await this.prisma.dataRequest.findMany({
      where: { userId: user.id, exportFileKey: { not: null } },
      select: { id: true, exportFileKey: true },
    });
    for (const e of exports) {
      await this.storage.delete(e.exportFileKey!).catch(() => undefined);
      await this.prisma.dataRequest.update({ where: { id: e.id }, data: { exportFileKey: null } });
    }
    await this.leaderboard
      .rebuildAll()
      .catch((err: unknown) =>
        this.logger.error(`Leaderboard rebuild after deletion failed: ${String(err)}`),
      );
    // The old address is used one last time, to confirm.
    await this.email.send(user.email, 'account-deleted', { fullName: user.fullName, certificates });
    return { type: 'DELETE' as const };
  }
}
