import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { Prisma, type AdminUser, type LiveClass, type Role, type User } from '@codeforge/db';
import { attendanceStats, buildIcs, displayName, type ApiEnv } from '@codeforge/validation';
import { Queue, Worker } from 'bullmq';
import { EgressStatus } from 'livekit-server-sdk';
import { Redis } from 'ioredis';
import { randomBytes } from 'node:crypto';
import { ApiError } from '../common/api-error.js';
import { Clock } from '../common/clock.js';
import { activeWhere } from '../commerce/entitlement.service.js';
import { API_ENV } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { EmailService } from '../email/email.service.js';
import { LiveEvents } from './live-events.js';
import { LiveKitService } from './livekit.service.js';

const DAY_MS = 86_400_000;
const REMINDER_QUEUE = 'live-reminders';

type Staff = AdminUser & { role: Role };
const isSuper = (admin: Staff) => admin.role.permissions.includes('*');

/**
 * Live classes (SPEC §2.8): scheduling, going live, viewer tokens, attendance from LiveKit's
 * signed webhooks, recordings via Egress, analytics and reminders.
 */
@Injectable()
export class LiveService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LiveService.name);
  private queue?: Queue;
  private worker?: Worker;
  private connections: Redis[] = [];

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly livekit: LiveKitService,
    private readonly email: EmailService,
    private readonly clock: Clock,
    private readonly events: LiveEvents,
  ) {}

  /** Tells every open class page and chat about a status change (no waiting for a poll). */
  private broadcast(live: LiveClass) {
    this.events.toClass(live.id, 'state', {
      status: live.status,
      chatLocked: live.chatLocked,
      slowModeSeconds: live.slowModeSeconds,
    });
    return live;
  }

  // -------------------------------------------------------------------------
  // Reminders: a repeating job every minute (queue mode); tests call sendDueReminders().
  // -------------------------------------------------------------------------

  async onModuleInit(): Promise<void> {
    if (this.env.EMAIL_DELIVERY !== 'queue') return;
    const connection = () => {
      const redis = new Redis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
      this.connections.push(redis);
      return redis;
    };
    this.queue = new Queue(REMINDER_QUEUE, { connection: connection() });
    await this.queue.upsertJobScheduler('every-minute', { every: 60_000 }, { name: 'reminders' });
    this.worker = new Worker(REMINDER_QUEUE, () => this.sendDueReminders(), {
      connection: connection(),
    });
    this.worker.on('failed', (_job, error) =>
      this.logger.warn(`Reminder run failed: ${error.message}`),
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
    await Promise.all(this.connections.map((c) => c.quit().catch(() => undefined)));
  }

  private now() {
    return new Date(this.clock.now());
  }

  /** Students who may join: an active subscription to the course, account active. */
  private entitledStudents(courseId: string) {
    return this.prisma.user.findMany({
      where: {
        status: 'ACTIVE',
        deletedAt: null,
        entitlements: { some: { courseId, ...activeWhere(this.now()) } },
      },
      select: { id: true, email: true, fullName: true },
    });
  }

  /** 24 hours and 15 minutes before each class (SPEC §2.8). Safe to run repeatedly. */
  async sendDueReminders(): Promise<{ sent: number }> {
    const now = this.now();
    const soon = await this.prisma.liveClass.findMany({
      where: {
        status: 'SCHEDULED',
        scheduledStartAt: { gt: now, lte: new Date(now.getTime() + DAY_MS) },
        OR: [{ reminder24hSentAt: null }, { reminder15mSentAt: null }],
      },
      include: { course: { select: { title: true } } },
    });
    let sent = 0;
    for (const c of soon) {
      const minutes = (c.scheduledStartAt.getTime() - now.getTime()) / 60_000;
      const kind =
        minutes <= 15 ? (c.reminder15mSentAt ? null : '15m') : c.reminder24hSentAt ? null : '24h';
      if (!kind) continue;
      // Claim the reminder first so two workers never both send it.
      const claimed = await this.prisma.liveClass.updateMany({
        where: {
          id: c.id,
          ...(kind === '15m' ? { reminder15mSentAt: null } : { reminder24hSentAt: null }),
        },
        // A class scheduled at short notice gets only the 15-minute reminder.
        data:
          kind === '15m'
            ? { reminder15mSentAt: now, reminder24hSentAt: c.reminder24hSentAt ?? now }
            : { reminder24hSentAt: now },
      });
      if (!claimed.count) continue;
      for (const s of await this.entitledStudents(c.courseId)) {
        await this.email.send(s.email, 'live-reminder', {
          fullName: s.fullName,
          title: c.title,
          courseTitle: c.course.title,
          startsAt: c.scheduledStartAt,
          durationMin: c.scheduledDurationMin,
          soon: kind === '15m',
          url: `${this.env.LEARN_URL}/live/${c.id}`,
        });
        sent++;
      }
    }
    return { sent };
  }

  // -------------------------------------------------------------------------
  // Scheduling (ADMIN)
  // -------------------------------------------------------------------------

  async schedule(
    admin: Staff,
    input: {
      courseId: string;
      title: string;
      description?: string | null;
      scheduledStartAt: string;
      scheduledDurationMin: number;
      hostAdminId?: string;
    },
  ) {
    const start = new Date(input.scheduledStartAt);
    if (start.getTime() < this.clock.now() - 5 * 60_000) {
      throw ApiError.badRequest('in_the_past', 'Choose a start time in the future.', {
        scheduledStartAt: 'Choose a start time in the future.',
      });
    }
    const course = await this.prisma.course.findUnique({ where: { id: input.courseId } });
    if (!course)
      throw ApiError.badRequest('unknown_course', 'Choose a course.', {
        courseId: 'Choose a course.',
      });
    const hostId = await this.validHost(admin, input.hostAdminId);
    return this.prisma.liveClass.create({
      data: {
        courseId: course.id,
        hostAdminId: hostId,
        title: input.title,
        description: input.description ?? null,
        scheduledStartAt: start,
        scheduledDurationMin: input.scheduledDurationMin,
        roomName: `live-${randomBytes(9).toString('base64url')}`,
      },
    });
  }

  private async validHost(admin: Staff, hostAdminId?: string): Promise<string> {
    if (!hostAdminId || hostAdminId === admin.id) return admin.id;
    const host = await this.prisma.adminUser.findUnique({
      where: { id: hostAdminId },
      include: { role: true },
    });
    const canHost = host?.role.permissions.some(
      (p) => p === '*' || p === 'live.host' || p === 'live.*',
    );
    if (!host || host.status !== 'ACTIVE' || !canHost) {
      throw ApiError.badRequest(
        'invalid_host',
        'Choose a staff member who can host live classes.',
        { hostAdminId: 'Choose a staff member who can host live classes.' },
      );
    }
    return host.id;
  }

  async update(admin: Staff, id: string, input: Parameters<LiveService['schedule']>[1]) {
    const live = await this.find(id);
    if (live.status !== 'SCHEDULED')
      throw ApiError.conflict('not_editable', 'Only scheduled classes can be edited.');
    const start = new Date(input.scheduledStartAt);
    const moved = start.getTime() !== live.scheduledStartAt.getTime();
    return this.prisma.liveClass.update({
      where: { id },
      data: {
        courseId: input.courseId,
        hostAdminId: await this.validHost(admin, input.hostAdminId ?? live.hostAdminId),
        title: input.title,
        description: input.description ?? null,
        scheduledStartAt: start,
        scheduledDurationMin: input.scheduledDurationMin,
        // A new time gets new reminders.
        ...(moved ? { reminder24hSentAt: null, reminder15mSentAt: null } : {}),
      },
    });
  }

  async cancel(id: string) {
    const live = await this.find(id);
    if (live.status !== 'SCHEDULED')
      throw ApiError.conflict('not_cancellable', 'Only scheduled classes can be cancelled.');
    const updated = await this.prisma.liveClass.update({
      where: { id },
      data: { status: 'CANCELLED', cancelledAt: this.now() },
      include: { course: { select: { title: true } } },
    });
    for (const s of await this.entitledStudents(live.courseId)) {
      await this.email.send(s.email, 'live-cancelled', {
        fullName: s.fullName,
        title: updated.title,
        courseTitle: updated.course.title,
        startsAt: updated.scheduledStartAt,
      });
    }
    return this.broadcast(updated);
  }

  async find(id: string) {
    const live = await this.prisma.liveClass.findUnique({ where: { id } });
    if (!live) throw new ApiError(404, 'not_found', 'That live class was not found.');
    return live;
  }

  // -------------------------------------------------------------------------
  // Going live (host studio)
  // -------------------------------------------------------------------------

  private assertCanHost(admin: Staff, live: LiveClass) {
    if (live.hostAdminId !== admin.id && !isSuper(admin)) {
      throw ApiError.forbidden(
        'not_host',
        'Only the host of this class (or a Super Admin) can run its studio.',
      );
    }
  }

  /** Opens the room and returns the host's publishing token. Calling it again rejoins. */
  async studioToken(admin: Staff, id: string) {
    this.livekit.assertConfigured();
    const live = await this.find(id);
    this.assertCanHost(admin, live);
    if (live.status === 'ENDED' || live.status === 'CANCELLED') {
      throw ApiError.conflict('class_closed', 'This class has ended.');
    }
    await this.livekit.gateway.ensureRoom(live.roomName);
    return {
      url: this.livekit.publicUrl,
      token: await this.livekit.hostToken(live.roomName, admin.id, admin.fullName),
      status: live.status,
    };
  }

  async goLive(admin: Staff, id: string) {
    const live = await this.find(id);
    this.assertCanHost(admin, live);
    if (live.status !== 'SCHEDULED')
      throw ApiError.conflict('not_scheduled', 'This class is not waiting to start.');
    return this.broadcast(
      await this.prisma.liveClass.update({
        where: { id },
        data: { status: 'LIVE', actualStartAt: this.now() },
      }),
    );
  }

  async end(admin: Staff, id: string) {
    const live = await this.find(id);
    this.assertCanHost(admin, live);
    if (live.status !== 'LIVE') throw ApiError.conflict('not_live', 'This class is not live.');
    if (live.recordingStatus === 'RECORDING' && live.recordingEgressId) {
      await this.stopRecording(admin, id).catch((e: unknown) =>
        this.logger.warn(`Stopping recording: ${String(e)}`),
      );
    }
    const endedAt = this.now();
    await this.prisma.liveAttendance.updateMany({
      where: { liveClassId: id, leftAt: null },
      data: { leftAt: endedAt },
    });
    const stats = await this.stats({ ...live, actualEndAt: endedAt });
    const updated = await this.prisma.liveClass.update({
      where: { id },
      data: {
        status: 'ENDED',
        actualEndAt: endedAt,
        peakConcurrentViewers: stats.peakConcurrent,
        uniqueViewers: stats.uniqueViewers,
      },
    });
    if (this.livekit.configured) await this.livekit.gateway.deleteRoom(live.roomName);
    return this.broadcast(updated);
  }

  // -------------------------------------------------------------------------
  // Viewers (LEARN)
  // -------------------------------------------------------------------------

  async viewerToken(user: User, id: string) {
    this.livekit.assertConfigured();
    const live = await this.find(id);
    if (live.status !== 'LIVE') {
      throw ApiError.conflict(
        'not_live',
        live.status === 'SCHEDULED' ? 'The class has not started yet.' : 'This class is not live.',
      );
    }
    if (await this.prisma.liveRemoval.count({ where: { liveClassId: id, userId: user.id } })) {
      throw ApiError.forbidden('removed', 'You were removed from this class by the moderator.');
    }
    return {
      url: this.livekit.publicUrl,
      token: await this.livekit.viewerToken(
        live.roomName,
        user.id,
        displayName(user.fullName, user.nickname),
      ),
    };
  }

  ics(live: LiveClass) {
    return buildIcs({
      uid: live.id,
      title: live.title,
      description: live.description,
      start: live.scheduledStartAt,
      durationMin: live.scheduledDurationMin,
      url: `${this.env.LEARN_URL}/live/${live.id}`,
      cancelled: live.status === 'CANCELLED',
      stamp: this.now(),
    });
  }

  // -------------------------------------------------------------------------
  // LiveKit webhooks: attendance, room end, recordings
  // -------------------------------------------------------------------------

  async handleWebhook(rawBody: string | undefined, auth: string | undefined) {
    const event = await this.livekit.receiveWebhook(rawBody ?? '', auth);
    const eventId = event.id || `${event.event}:${event.createdAt}`;
    try {
      await this.prisma.webhookEvent.create({
        data: {
          provider: 'livekit',
          eventId,
          eventType: event.event,
          payload: JSON.parse(rawBody ?? '{}') as Prisma.InputJsonValue,
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        return { status: 'duplicate' };
      throw error;
    }
    const roomName = event.room?.name ?? event.egressInfo?.roomName;
    const live = roomName ? await this.prisma.liveClass.findUnique({ where: { roomName } }) : null;
    let status = 'ignored';
    if (live) {
      const at = event.createdAt ? new Date(Number(event.createdAt) * 1000) : this.now();
      const identity = event.participant?.identity ?? '';
      const userId = identity.startsWith('u:') ? identity.slice(2) : null;
      switch (event.event) {
        case 'participant_joined':
          if (userId) {
            await this.prisma.liveAttendance.create({
              data: { liveClassId: live.id, userId, joinedAt: at },
            });
            status = 'joined';
          }
          break;
        case 'participant_left':
          if (userId) {
            const open = await this.prisma.liveAttendance.findFirst({
              where: { liveClassId: live.id, userId, leftAt: null },
              orderBy: { joinedAt: 'desc' },
            });
            if (open)
              await this.prisma.liveAttendance.update({
                where: { id: open.id },
                data: { leftAt: at },
              });
            status = 'left';
          }
          break;
        case 'room_finished':
          await this.prisma.liveAttendance.updateMany({
            where: { liveClassId: live.id, leftAt: null },
            data: { leftAt: at },
          });
          status = 'room_finished';
          break;
        case 'egress_ended': {
          const info = event.egressInfo!;
          const ok = info.status === EgressStatus.EGRESS_COMPLETE;
          const durationNs = info.fileResults?.[0]?.duration ?? 0n;
          await this.prisma.liveClass.update({
            where: { id: live.id },
            data: ok
              ? {
                  recordingStatus: 'READY',
                  recordingDurationSec: Math.round(Number(durationNs) / 1e9) || null,
                }
              : { recordingStatus: 'FAILED' },
          });
          status = ok ? 'recording_ready' : 'recording_failed';
          break;
        }
      }
    }
    await this.prisma.webhookEvent.update({
      where: { provider_eventId: { provider: 'livekit', eventId } },
      data: { processedAt: this.now() },
    });
    return { status };
  }

  // -------------------------------------------------------------------------
  // Recordings (Egress)
  // -------------------------------------------------------------------------

  async startRecording(admin: Staff, id: string) {
    this.livekit.assertConfigured();
    const live = await this.find(id);
    this.assertCanHost(admin, live);
    if (live.status !== 'LIVE')
      throw ApiError.conflict('not_live', 'Recording can start once the class is live.');
    if (live.recordingStatus === 'RECORDING')
      throw ApiError.conflict('already_recording', 'The class is already being recorded.');
    if (live.recordingStatus === 'ATTACHED' || live.recordingStatus === 'READY') {
      throw ApiError.conflict('already_recorded', 'This class already has a recording.');
    }
    const key = `recordings/${live.id}/${this.now().toISOString().replace(/[:.]/g, '-')}.mp4`;
    let egressId: string;
    try {
      egressId = await this.livekit.gateway.startRecording(live.roomName, key);
    } catch (error) {
      this.logger.error(`Egress start failed: ${error instanceof Error ? error.message : error}`);
      throw new ApiError(
        502,
        'recording_unavailable',
        'Recording could not start. Check that the recording service (Egress) is running.',
      );
    }
    return this.prisma.liveClass.update({
      where: { id },
      data: {
        recordingStatus: 'RECORDING',
        recordingEgressId: egressId,
        recordingFileKey: key,
        recordingStartedAt: this.now(),
      },
    });
  }

  async stopRecording(admin: Staff, id: string) {
    const live = await this.find(id);
    this.assertCanHost(admin, live);
    if (live.recordingStatus !== 'RECORDING' || !live.recordingEgressId) {
      throw ApiError.conflict('not_recording', 'The class is not being recorded.');
    }
    await this.livekit.gateway.stopRecording(live.recordingEgressId);
    // The file is ready when Egress reports egress_ended.
    return this.prisma.liveClass.update({ where: { id }, data: { recordingStatus: 'PROCESSING' } });
  }

  /**
   * Attaches the recording as an optional sub-chapter (plan decision D1), in draft so it can be
   * reviewed and published from the course builder. In production the recording is uploaded to
   * VdoCipher first; in development the stored file can be used directly.
   */
  async attachRecording(
    id: string,
    input: {
      chapterId: string;
      title: string;
      source: 'vdocipher' | 'recording-file';
      vdocipherVideoId?: string;
    },
  ) {
    const live = await this.find(id);
    if (live.recordingStatus === 'ATTACHED')
      throw ApiError.conflict('already_attached', 'This recording is already attached.');
    if (input.source === 'recording-file') {
      if (this.env.NODE_ENV === 'production') {
        throw ApiError.badRequest(
          'vdocipher_required',
          'Upload the recording to VdoCipher and enter its id.',
        );
      }
      if (live.recordingStatus !== 'READY' || !live.recordingFileKey) {
        throw ApiError.conflict(
          'no_recording',
          'There is no finished recording for this class yet.',
        );
      }
    }
    const chapter = await this.prisma.chapter.findFirst({
      where: { id: input.chapterId, courseId: live.courseId },
    });
    if (!chapter)
      throw ApiError.badRequest('invalid_chapter', 'Choose a chapter of this course.', {
        chapterId: 'Choose a chapter of this course.',
      });
    const durationSec =
      live.recordingDurationSec ??
      (live.actualStartAt && live.actualEndAt
        ? Math.round((live.actualEndAt.getTime() - live.actualStartAt.getTime()) / 1000)
        : live.scheduledDurationMin * 60);

    return this.prisma.$transaction(async (tx) => {
      const last = await tx.subChapter.aggregate({
        where: { chapterId: chapter.id },
        _max: { position: true },
      });
      const video = await tx.videoAsset.create({
        data:
          input.source === 'vdocipher'
            ? {
                provider: 'VDOCIPHER',
                externalId: input.vdocipherVideoId!,
                title: input.title,
                durationSec,
                status: 'READY',
              }
            : {
                provider: 'DEV_LOCAL',
                externalId: live.recordingFileKey!,
                title: input.title,
                durationSec,
                status: 'READY',
              },
      });
      const sub = await tx.subChapter.create({
        data: {
          chapterId: chapter.id,
          position: (last._max.position ?? 0) + 1,
          title: input.title,
          summary: live.description,
          kind: 'LIVE_RECORDING',
          isRequired: false,
          status: 'DRAFT',
          videoAssetId: video.id,
        },
      });
      await tx.liveClass.update({
        where: { id },
        data: {
          recordingStatus: 'ATTACHED',
          recordingVideoAssetId: video.id,
          recordingSubChapterId: sub.id,
        },
      });
      return { subChapterId: sub.id, courseId: live.courseId };
    });
  }

  // -------------------------------------------------------------------------
  // Analytics (ADMIN)
  // -------------------------------------------------------------------------

  private async stats(live: LiveClass) {
    const start = live.actualStartAt ?? live.scheduledStartAt;
    const end = live.actualEndAt ?? this.now();
    const rows = await this.prisma.liveAttendance.findMany({ where: { liveClassId: live.id } });
    return attendanceStats(rows, start, end);
  }

  async analytics(id: string) {
    const live = await this.find(id);
    const stats = await this.stats(live);
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...stats.secondsByUser.keys()] } },
      select: { id: true, fullName: true, email: true },
    });
    const joins = await this.prisma.liveAttendance.groupBy({
      by: ['userId'],
      where: { liveClassId: id },
      _count: true,
    });
    const [messages, connectedNow] = await Promise.all([
      this.prisma.chatMessage.count({ where: { liveClassId: id, deletedAt: null } }),
      live.status === 'LIVE'
        ? this.prisma.liveAttendance.findMany({
            where: { liveClassId: id, leftAt: null },
            distinct: ['userId'],
            select: { userId: true },
          })
        : [],
    ]);
    return {
      uniqueViewers: stats.uniqueViewers,
      peakConcurrent: stats.peakConcurrent,
      averageMinutes: stats.averageMinutes,
      viewersNow: connectedNow.length,
      chatMessages: messages,
      students: users
        .map((u) => ({
          userId: u.id,
          fullName: u.fullName,
          email: u.email,
          minutes: Math.round(((stats.secondsByUser.get(u.id) ?? 0) / 60) * 10) / 10,
          joins: joins.find((j) => j.userId === u.id)?._count ?? 0,
        }))
        .sort((a, b) => b.minutes - a.minutes),
    };
  }
}
