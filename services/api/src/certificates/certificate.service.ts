import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Certificate, Prisma } from '@codeforge/db';
import { certificateNumber, istYear, type ApiEnv } from '@codeforge/validation';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { randomBytes } from 'node:crypto';
import { ApiError } from '../common/api-error.js';
import { Clock } from '../common/clock.js';
import { nextInSeries } from '../commerce/sequence.js';
import { API_ENV } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { EmailService } from '../email/email.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { StorageService } from '../storage/storage.service.js';
import { renderCertificate } from './certificate-pdf.js';

const QUEUE = 'certificates';
const PUBLISHED = { status: 'PUBLISHED' as const };

/**
 * Certificates (SPEC §2.10). Issued automatically when every required sub-chapter of a course is
 * complete and its test passed (optional recordings do not count, decision D1). Before the first
 * certificate the student confirms the spelling of their name once; it is then locked and only an
 * admin can correct it (by reissuing).
 */
@Injectable()
export class CertificateService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CertificateService.name);
  private queue?: Queue<{ id: string }>;
  private worker?: Worker<{ id: string }>;
  private connections: Redis[] = [];

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly email: EmailService,
    private readonly settings: SettingsService,
    private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    if (this.env.EMAIL_DELIVERY !== 'queue') return;
    const connection = () => {
      const r = new Redis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
      this.connections.push(r);
      return r;
    };
    this.queue = new Queue(QUEUE, { connection: connection() });
    this.worker = new Worker(QUEUE, (job) => this.deliver(job.data.id), {
      connection: connection(),
      concurrency: 2,
    });
    this.worker.on('failed', (job, error) =>
      this.logger.warn(`Certificate job ${job?.id} failed: ${error.message}`),
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
    await Promise.all(this.connections.map((c) => c.quit().catch(() => undefined)));
  }

  // -------------------------------------------------------------------------
  // Eligibility and issuing
  // -------------------------------------------------------------------------

  /** Completion time when every required published sub-chapter is complete, else null. */
  async completedAt(userId: string, courseId: string): Promise<Date | null> {
    const required = await this.prisma.subChapter.findMany({
      where: { isRequired: true, ...PUBLISHED, chapter: { courseId, ...PUBLISHED } },
      select: { id: true },
    });
    if (!required.length) return null;
    const done = await this.prisma.lessonProgress.findMany({
      where: {
        userId,
        subChapterId: { in: required.map((r) => r.id) },
        completedAt: { not: null },
      },
      select: { completedAt: true },
    });
    if (done.length < required.length) return null;
    return new Date(Math.max(...done.map((d) => d.completedAt!.getTime())));
  }

  private active(userId: string, courseId: string) {
    return this.prisma.certificate.findFirst({ where: { userId, courseId, revokedAt: null } });
  }

  /**
   * Called after a sub-chapter is completed. Issues the certificate when the course is finished
   * and the name is confirmed; otherwise the dashboard asks the student to confirm the name.
   */
  async checkAndIssue(
    userId: string,
    courseId: string,
  ): Promise<'issued' | 'name_unconfirmed' | 'not_complete' | 'already'> {
    if (await this.active(userId, courseId)) return 'already';
    const completedAt = await this.completedAt(userId, courseId);
    if (!completedAt) return 'not_complete';
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.nameLockedAt) return 'name_unconfirmed';
    await this.issue(userId, courseId, completedAt, user.fullName);
    return 'issued';
  }

  private async issue(
    userId: string,
    courseId: string,
    completedAt: Date,
    name: string,
    replacesId?: string,
  ): Promise<Certificate> {
    const certificate = await this.prisma.$transaction(async (tx) => {
      // One active certificate per student and course, even if two requests race.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
      const existing = await tx.certificate.findFirst({
        where: { userId, courseId, revokedAt: null },
      });
      if (existing) return existing;
      const year = istYear(new Date(this.clock.now()));
      return tx.certificate.create({
        data: {
          certificateNumber: certificateNumber(year, await nextInSeries(tx, 'CERT', String(year))),
          verificationId: randomBytes(12).toString('base64url'),
          userId,
          courseId,
          nameOnCertificate: name,
          completedAt,
          issuedAt: new Date(this.clock.now()),
          replacesId: replacesId ?? null,
        },
      });
    });
    await this.dispatch(certificate.id);
    return certificate;
  }

  /** The student confirms (or corrects) the spelling once; pending certificates are then issued. */
  async confirmName(userId: string, fullName: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.nameLockedAt) {
      throw ApiError.conflict(
        'name_locked',
        'Your name has already been confirmed. Write to us if it needs correcting.',
      );
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: { fullName, nameLockedAt: new Date(this.clock.now()) },
    });
    const courses = await this.prisma.course.findMany({ select: { id: true } });
    const issued: string[] = [];
    for (const c of courses) {
      if ((await this.checkAndIssue(userId, c.id)) === 'issued') issued.push(c.id);
    }
    return { issued: issued.length };
  }

  // -------------------------------------------------------------------------
  // ADMIN: revoke, reissue, correct name
  // -------------------------------------------------------------------------

  async revoke(adminId: string, id: string, reason: string) {
    const c = await this.prisma.certificate.findUnique({ where: { id } });
    if (!c) throw new ApiError(404, 'not_found', 'That certificate was not found.');
    if (c.revokedAt)
      throw ApiError.conflict('already_revoked', 'This certificate is already revoked.');
    return this.prisma.certificate.update({
      where: { id },
      data: {
        revokedAt: new Date(this.clock.now()),
        revokedReason: reason,
        revokedByAdminId: adminId,
      },
    });
  }

  /** Replaces a certificate (e.g. after an admin corrects the name): new number, old one revoked. */
  async reissue(adminId: string, id: string, correctedName?: string) {
    const old = await this.prisma.certificate.findUnique({ where: { id } });
    if (!old) throw new ApiError(404, 'not_found', 'That certificate was not found.');
    if (correctedName) {
      await this.prisma.user.update({
        where: { id: old.userId },
        data: { fullName: correctedName, nameLockedAt: new Date(this.clock.now()) },
      });
    }
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: old.userId } });
    if (!old.revokedAt) {
      await this.prisma.certificate.update({
        where: { id },
        data: {
          revokedAt: new Date(this.clock.now()),
          revokedReason: 'Replaced by a reissued certificate.',
          revokedByAdminId: adminId,
        },
      });
    }
    return this.issue(old.userId, old.courseId, old.completedAt, user.fullName, old.id);
  }

  async setImage(kind: 'signature' | 'seal', bytes: Buffer, type: 'png' | 'jpeg') {
    const key = `certificates/branding/${kind}-${randomBytes(6).toString('hex')}.${type === 'png' ? 'png' : 'jpg'}`;
    await this.storage.put(key, bytes, type === 'png' ? 'image/png' : 'image/jpeg');
    const settingKey = kind === 'signature' ? 'certificate.signatureKey' : 'certificate.sealKey';
    const old = await this.settings.get<string>(settingKey, '');
    await this.prisma.setting.upsert({
      where: { key: settingKey },
      create: { key: settingKey, value: key },
      update: { value: key },
    });
    this.settings.invalidate(settingKey);
    if (old) await this.storage.delete(old);
    return key;
  }

  // -------------------------------------------------------------------------
  // PDF and email
  // -------------------------------------------------------------------------

  async dispatch(id: string) {
    if (this.queue) {
      await this.queue.add(
        'deliver',
        { id },
        { jobId: `cert-${id}`, attempts: 6, backoff: { type: 'exponential', delay: 15_000 } },
      );
      return;
    }
    await this.deliver(id).catch((e: unknown) =>
      this.logger.error(`Certificate ${id}: ${e instanceof Error ? e.message : e}`),
    );
  }

  private async deliver(id: string) {
    const { key } = await this.pdf(id);
    const c = await this.prisma.certificate.findUniqueOrThrow({
      where: { id },
      include: { user: true, course: { select: { title: true } } },
    });
    if (c.emailedAt || c.revokedAt) return;
    await this.email.send(
      c.user.email,
      'certificate-issued',
      {
        fullName: c.user.fullName,
        courseTitle: c.course.title,
        number: c.certificateNumber,
        verifyUrl: `${this.env.SITE_URL}/verify/${c.verificationId}`,
        dashboardUrl: `${this.env.LEARN_URL}/dashboard`,
      },
      {
        attachments: [
          {
            filename: `${c.certificateNumber}.pdf`,
            contentType: 'application/pdf',
            storageKey: key,
          },
        ],
      },
    );
    await this.prisma.certificate.update({
      where: { id },
      data: { emailedAt: new Date(this.clock.now()) },
    });
  }

  private async image(settingKey: string): Promise<Buffer | null> {
    const key = await this.settings.get<string>(settingKey, '');
    return key ? this.storage.getBuffer(key).catch(() => null) : null;
  }

  /** Storage key of the certificate PDF, rendering it on first use. */
  async pdf(id: string, tx?: Prisma.TransactionClient): Promise<{ key: string; filename: string }> {
    const db = tx ?? this.prisma;
    const c = await db.certificate.findUniqueOrThrow({
      where: { id },
      include: { course: { select: { title: true } } },
    });
    const filename = `${c.certificateNumber}.pdf`;
    if (c.pdfKey) return { key: c.pdfKey, filename };
    const [signatoryName, signatoryTitle, signature, seal] = await Promise.all([
      this.settings.get<string>('certificate.signatoryName', ''),
      this.settings.get<string>('certificate.signatoryTitle', ''),
      this.image('certificate.signatureKey'),
      this.image('certificate.sealKey'),
    ]);
    const real = (v: string) => (/\[|\(placeholder\)/i.test(v) ? '' : v);
    const bytes = await renderCertificate({
      number: c.certificateNumber,
      name: c.nameOnCertificate,
      courseTitle: c.course.title,
      completedAt: c.completedAt,
      verifyUrl: `${this.env.SITE_URL}/verify/${c.verificationId}`,
      signatory: { name: real(signatoryName), title: real(signatoryTitle) },
      signature,
      seal,
    });
    const key = `certificates/${c.completedAt.getUTCFullYear()}/${c.certificateNumber}.pdf`;
    await this.storage.put(key, Buffer.from(bytes), 'application/pdf');
    await db.certificate.update({ where: { id }, data: { pdfKey: key } });
    return { key, filename };
  }
}
