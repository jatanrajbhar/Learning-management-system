import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import {
  attachRecordingSchema,
  chatLockSchema,
  liveClassInputSchema,
  muteSchema,
  removeFromSessionSchema,
  slowModeSchema,
  unmuteSchema,
} from '@codeforge/validation';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AdminAuthGuard, RequirePermissions } from '../admin-auth/admin-auth.guard.js';
import { AuditService } from '../admin/audit.service.js';
import { uuidParam } from '../admin/common/params.js';
import { ApiError } from '../common/api-error.js';
import { Clock } from '../common/clock.js';
import { istStamp, toCsv } from '../common/csv.js';
import { CurrentAdmin, type AdminAuth } from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { PrismaService } from '../database/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import { ChatService } from './chat.service.js';
import { LiveService } from './live.service.js';
import { LiveKitService } from './livekit.service.js';

type LiveInput = z.output<typeof liveClassInputSchema>;
const scopeQuery = z.object({ scope: z.enum(['upcoming', 'past']).default('upcoming') });

/** ADMIN live classes (SPEC §3): schedule, studio, recordings, moderation, analytics. */
@Controller('admin/live-classes')
@UseGuards(AdminAuthGuard)
export class AdminLiveController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly live: LiveService,
    private readonly chat: ChatService,
    private readonly livekit: LiveKitService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly clock: Clock,
  ) {}

  // ---- Listing and scheduling --------------------------------------------------

  @Get()
  @RequirePermissions('live.moderate')
  async list(@Query(new ZodPipe(scopeQuery)) q: z.output<typeof scopeQuery>) {
    const now = new Date(this.clock.now() - 6 * 3600_000);
    const classes = await this.prisma.liveClass.findMany({
      where:
        q.scope === 'upcoming'
          ? { status: { in: ['SCHEDULED', 'LIVE'] }, scheduledStartAt: { gte: now } }
          : {
              OR: [
                { status: { in: ['ENDED', 'CANCELLED'] } },
                { scheduledStartAt: { lt: now }, status: 'SCHEDULED' },
              ],
            },
      orderBy: { scheduledStartAt: q.scope === 'upcoming' ? 'asc' : 'desc' },
      take: 100,
      include: {
        course: { select: { title: true } },
        host: { select: { fullName: true } },
        _count: { select: { messages: true } },
      },
    });
    return { classes, liveConfigured: this.livekit.configured };
  }

  /** Courses and possible hosts for the scheduling form. */
  @Get('options')
  @RequirePermissions('live.host')
  async options() {
    const [courses, hosts] = await Promise.all([
      this.prisma.course.findMany({
        orderBy: { position: 'asc' },
        select: { id: true, title: true, status: true },
      }),
      this.prisma.adminUser.findMany({
        where: {
          status: 'ACTIVE',
          role: { permissions: { hasSome: ['*', 'live.host', 'live.*'] } },
        },
        orderBy: { fullName: 'asc' },
        select: { id: true, fullName: true },
      }),
    ]);
    return { courses, hosts };
  }

  @Post()
  @RequirePermissions('live.host')
  @HttpCode(201)
  async create(
    @Body(new ZodPipe(liveClassInputSchema)) body: LiveInput,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const created = await this.live.schedule(auth.admin, body);
    await this.audit.record(auth, req, {
      action: 'live.schedule',
      entityType: 'LiveClass',
      entityId: created.id,
      after: created,
    });
    return created;
  }

  @Get(':id')
  @RequirePermissions('live.moderate')
  async detail(@Param('id', uuidParam) id: string) {
    const c = await this.prisma.liveClass.findUnique({
      where: { id },
      include: {
        course: {
          select: {
            id: true,
            title: true,
            slug: true,
            chapters: {
              orderBy: { position: 'asc' },
              select: { id: true, title: true, position: true },
            },
          },
        },
        host: { select: { id: true, fullName: true } },
        recordingSubChapter: { select: { id: true, title: true, status: true } },
      },
    });
    if (!c) throw new ApiError(404, 'not_found', 'That live class was not found.');
    const { roomName: _room, recordingEgressId: _egress, ...rest } = c;
    return { ...rest, liveConfigured: this.livekit.configured };
  }

  @Patch(':id')
  @RequirePermissions('live.host')
  async update(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(liveClassInputSchema)) body: LiveInput,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.live.find(id);
    const after = await this.live.update(auth.admin, id, body);
    await this.audit.record(auth, req, {
      action: 'live.update',
      entityType: 'LiveClass',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  @Post(':id/cancel')
  @RequirePermissions('live.host')
  @HttpCode(200)
  async cancel(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const after = await this.live.cancel(id);
    await this.audit.record(auth, req, {
      action: 'live.cancel',
      entityType: 'LiveClass',
      entityId: id,
    });
    return after;
  }

  // ---- Studio -------------------------------------------------------------------

  @Post(':id/studio-token')
  @RequirePermissions('live.host')
  @HttpCode(200)
  studioToken(@Param('id', uuidParam) id: string, @CurrentAdmin() auth: AdminAuth) {
    return this.live.studioToken(auth.admin, id);
  }

  @Post(':id/go-live')
  @RequirePermissions('live.host')
  @HttpCode(200)
  async goLive(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const after = await this.live.goLive(auth.admin, id);
    await this.audit.record(auth, req, {
      action: 'live.start',
      entityType: 'LiveClass',
      entityId: id,
    });
    return after;
  }

  @Post(':id/end')
  @RequirePermissions('live.host')
  @HttpCode(200)
  async end(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const after = await this.live.end(auth.admin, id);
    await this.audit.record(auth, req, {
      action: 'live.end',
      entityType: 'LiveClass',
      entityId: id,
    });
    return after;
  }

  // ---- Recording ----------------------------------------------------------------

  @Post(':id/recording/start')
  @RequirePermissions('live.host')
  @HttpCode(200)
  async startRecording(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const after = await this.live.startRecording(auth.admin, id);
    await this.audit.record(auth, req, {
      action: 'live.recording.start',
      entityType: 'LiveClass',
      entityId: id,
    });
    return { recordingStatus: after.recordingStatus };
  }

  @Post(':id/recording/stop')
  @RequirePermissions('live.host')
  @HttpCode(200)
  async stopRecording(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const after = await this.live.stopRecording(auth.admin, id);
    await this.audit.record(auth, req, {
      action: 'live.recording.stop',
      entityType: 'LiveClass',
      entityId: id,
    });
    return { recordingStatus: after.recordingStatus };
  }

  /** The finished MP4, to upload to VdoCipher. */
  @Get(':id/recording/file')
  @RequirePermissions('live.host')
  async recordingFile(
    @Param('id', uuidParam) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const live = await this.live.find(id);
    if (
      !live.recordingFileKey ||
      (live.recordingStatus !== 'READY' && live.recordingStatus !== 'ATTACHED')
    ) {
      throw ApiError.conflict('no_recording', 'There is no finished recording for this class yet.');
    }
    const file = await this.storage.get(live.recordingFileKey);
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', `attachment; filename="live-class-${id}.mp4"`);
    res.setHeader('Cache-Control', 'private, no-store');
    if (file.length) res.setHeader('Content-Length', String(file.length));
    return new StreamableFile(file.body);
  }

  @Post(':id/recording/attach')
  @RequirePermissions('courses.write')
  @HttpCode(201)
  async attach(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(attachRecordingSchema)) body: z.output<typeof attachRecordingSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const result = await this.live.attachRecording(id, body);
    await this.audit.record(auth, req, {
      action: 'live.recording.attach',
      entityType: 'LiveClass',
      entityId: id,
      after: result,
    });
    return result;
  }

  // ---- Chat and moderation (SPEC §2.9) --------------------------------------------------

  @Post(':id/chat-ticket')
  @RequirePermissions('live.moderate')
  @HttpCode(200)
  async chatTicket(@Param('id', uuidParam) id: string, @CurrentAdmin() auth: AdminAuth) {
    await this.live.find(id);
    return {
      ticket: await this.chat.issueTicket({ kind: 'staff', adminId: auth.admin.id, classId: id }),
    };
  }

  @Get(':id/participants')
  @RequirePermissions('live.moderate')
  participants(@Param('id', uuidParam) id: string) {
    return this.chat.participants(id).then((students) => ({ students }));
  }

  private async moderated(
    auth: AdminAuth,
    req: Request,
    id: string,
    action: string,
    details: object,
    run: () => Promise<void>,
  ) {
    await this.live.find(id);
    await run();
    await this.audit.record(auth, req, {
      action: `live.chat.${action}`,
      entityType: 'LiveClass',
      entityId: id,
      after: details,
    });
    return { ok: true };
  }

  @Post(':id/mute')
  @RequirePermissions('live.moderate')
  @HttpCode(200)
  mute(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(muteSchema)) body: z.output<typeof muteSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    return this.moderated(auth, req, id, 'mute', body, () =>
      this.chat.mute(auth.admin.id, id, body),
    );
  }

  @Post(':id/unmute')
  @RequirePermissions('live.moderate')
  @HttpCode(200)
  unmute(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(unmuteSchema)) body: z.output<typeof unmuteSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    return this.moderated(auth, req, id, 'unmute', body, () =>
      this.chat.unmute(auth.admin.id, id, body.userId),
    );
  }

  @Post(':id/remove')
  @RequirePermissions('live.moderate')
  @HttpCode(200)
  remove(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(removeFromSessionSchema)) body: z.output<typeof removeFromSessionSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    return this.moderated(auth, req, id, 'remove', body, () =>
      this.chat.remove(auth.admin.id, id, body, this.livekit),
    );
  }

  @Post(':id/messages/:messageId/delete')
  @RequirePermissions('live.moderate')
  @HttpCode(200)
  deleteMessage(
    @Param('id', uuidParam) id: string,
    @Param('messageId', uuidParam) messageId: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    return this.moderated(auth, req, id, 'delete', { messageId }, () =>
      this.chat.deleteMessage(auth.admin.id, id, messageId),
    );
  }

  @Post(':id/messages/:messageId/pin')
  @RequirePermissions('live.moderate')
  @HttpCode(200)
  pin(
    @Param('id', uuidParam) id: string,
    @Param('messageId', uuidParam) messageId: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    return this.moderated(auth, req, id, 'pin', { messageId }, () =>
      this.chat.pin(auth.admin.id, id, messageId),
    );
  }

  @Post(':id/unpin')
  @RequirePermissions('live.moderate')
  @HttpCode(200)
  unpin(@Param('id', uuidParam) id: string, @CurrentAdmin() auth: AdminAuth, @Req() req: Request) {
    return this.moderated(auth, req, id, 'unpin', {}, () => this.chat.unpin(auth.admin.id, id));
  }

  @Post(':id/slow-mode')
  @RequirePermissions('live.moderate')
  @HttpCode(200)
  slowMode(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(slowModeSchema)) body: z.output<typeof slowModeSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    return this.moderated(auth, req, id, 'slow_mode', body, () =>
      this.chat.setSlowMode(auth.admin.id, id, body.seconds),
    );
  }

  @Post(':id/lock')
  @RequirePermissions('live.moderate')
  @HttpCode(200)
  lock(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(chatLockSchema)) body: z.output<typeof chatLockSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    return this.moderated(auth, req, id, body.locked ? 'lock' : 'unlock', body, () =>
      this.chat.setLocked(auth.admin.id, id, body.locked),
    );
  }

  // ---- Analytics and exports ------------------------------------------------------------

  @Get(':id/analytics')
  @RequirePermissions('live.moderate')
  analytics(@Param('id', uuidParam) id: string) {
    return this.live.analytics(id);
  }

  @Get(':id/attendance.csv')
  @RequirePermissions('live.moderate')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Cache-Control', 'private, no-store')
  async attendanceCsv(
    @Param('id', uuidParam) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const a = await this.live.analytics(id);
    res.setHeader('Content-Disposition', `attachment; filename="attendance-${id}.csv"`);
    return toCsv(
      ['Student', 'Email', 'Minutes watched', 'Times joined'],
      a.students.map((s) => [s.fullName, s.email, s.minutes.toFixed(1), s.joins]),
    );
  }

  /** Chat transcript (SPEC §3), including deleted messages, marked as such. */
  @Get(':id/chat.csv')
  @RequirePermissions('live.moderate')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Cache-Control', 'private, no-store')
  async chatCsv(@Param('id', uuidParam) id: string, @Res({ passthrough: true }) res: Response) {
    await this.live.find(id);
    const messages = await this.prisma.chatMessage.findMany({
      where: { liveClassId: id },
      orderBy: { createdAt: 'asc' },
      include: {
        user: { select: { fullName: true, email: true } },
        adminUser: { select: { fullName: true, role: { select: { name: true } } } },
      },
    });
    res.setHeader('Content-Disposition', `attachment; filename="chat-${id}.csv"`);
    return toCsv(
      ['Time (IST)', 'Author', 'Email', 'Role', 'Message', 'Pinned', 'Deleted'],
      messages.map((m) => [
        istStamp(m.createdAt),
        m.user?.fullName ?? m.adminUser?.fullName ?? '',
        m.user?.email ?? '',
        m.adminUser ? m.adminUser.role.name : 'Student',
        m.body,
        m.pinnedAt ? 'Yes' : '',
        m.deletedAt ? `Deleted ${istStamp(m.deletedAt)}` : '',
      ]),
    );
  }
}
