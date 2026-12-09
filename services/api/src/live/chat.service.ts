import { HttpStatus, Injectable } from '@nestjs/common';
import type { AdminUser, ChatMessage, LiveClass, Prisma, Role, User } from '@codeforge/db';
import {
  CHAT,
  chatMessageSchema,
  DEFAULT_BLOCKED_WORDS,
  displayName,
  maskBlockedWords,
} from '@codeforge/validation';
import { randomBytes } from 'node:crypto';
import { ApiError } from '../common/api-error.js';
import { activeWhere } from '../commerce/entitlement.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { LiveEvents } from './live-events.js';
import type { LiveKitService } from './livekit.service.js';

/** Who is on the other end of a chat connection (from a redeemed ticket). */
export type ChatActor =
  | { kind: 'student'; userId: string; classId: string }
  | { kind: 'staff'; adminId: string; classId: string };

export interface ChatMessageView {
  id: string;
  body: string;
  createdAt: Date;
  pinned: boolean;
  author: {
    name: string;
    role: 'student' | 'faculty' | 'admin';
    badge: string | null;
    userId: string | null;
  };
}

const TICKET_TTL_SEC = 60;
const HISTORY = 100;
const MUTED_MESSAGE = 'You have been muted by the moderator.';

type MessageWithAuthors = ChatMessage & {
  user: Pick<User, 'id' | 'fullName' | 'nickname'> | null;
  adminUser:
    (Pick<AdminUser, 'id' | 'fullName'> & { role: Pick<Role, 'name' | 'permissions'> }) | null;
};

const authorsInclude = {
  user: { select: { id: true, fullName: true, nickname: true } },
  adminUser: {
    select: { id: true, fullName: true, role: { select: { name: true, permissions: true } } },
  },
} satisfies Prisma.ChatMessageInclude;

/**
 * Live chat (SPEC §2.9). Every rule is enforced here: lock, slow mode, one message per 3 seconds,
 * 500 characters, mutes for the session or permanently, removals, and the word filter (D12).
 */
@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly settings: SettingsService,
    private readonly events: LiveEvents,
  ) {}

  // -------------------------------------------------------------------------
  // Tickets: browsers fetch one through their own app (cookie session), then connect.
  // -------------------------------------------------------------------------

  async issueTicket(actor: ChatActor): Promise<string> {
    const ticket = randomBytes(24).toString('base64url');
    await this.redis.client.set(
      `chat:ticket:${ticket}`,
      JSON.stringify(actor),
      'EX',
      TICKET_TTL_SEC,
    );
    return ticket;
  }

  async redeemTicket(ticket: unknown): Promise<ChatActor> {
    if (typeof ticket !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(ticket)) {
      throw ApiError.unauthorized('invalid_ticket', 'Reload the page to rejoin the chat.');
    }
    const raw = await this.redis.client.getdel(`chat:ticket:${ticket}`);
    if (!raw) throw ApiError.unauthorized('invalid_ticket', 'Reload the page to rejoin the chat.');
    return JSON.parse(raw) as ChatActor;
  }

  // -------------------------------------------------------------------------
  // Reading
  // -------------------------------------------------------------------------

  view(m: MessageWithAuthors): ChatMessageView {
    if (m.adminUser) {
      const faculty = m.adminUser.role.name === 'Faculty';
      return {
        id: m.id,
        body: m.body,
        createdAt: m.createdAt,
        pinned: Boolean(m.pinnedAt),
        author: {
          name: m.adminUser.fullName,
          role: faculty ? 'faculty' : 'admin',
          badge: faculty ? 'Faculty' : 'Academy',
          userId: null,
        },
      };
    }
    return {
      id: m.id,
      body: m.body,
      createdAt: m.createdAt,
      pinned: Boolean(m.pinnedAt),
      author: {
        name: m.user ? displayName(m.user.fullName, m.user.nickname) : 'Former student',
        role: 'student',
        badge: null,
        userId: m.user?.id ?? null,
      },
    };
  }

  async snapshot(actor: ChatActor) {
    const live = await this.prisma.liveClass.findUniqueOrThrow({ where: { id: actor.classId } });
    const [recent, pinned] = await Promise.all([
      this.prisma.chatMessage.findMany({
        where: { liveClassId: live.id, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: HISTORY,
        include: authorsInclude,
      }),
      this.prisma.chatMessage.findFirst({
        where: { liveClassId: live.id, deletedAt: null, pinnedAt: { not: null } },
        orderBy: { pinnedAt: 'desc' },
        include: authorsInclude,
      }),
    ]);
    return {
      state: this.state(live),
      messages: recent.reverse().map((m) => this.view(m)),
      pinned: pinned ? this.view(pinned) : null,
      me:
        actor.kind === 'student'
          ? { canModerate: false, muted: await this.muteScope(actor.userId, live.id) }
          : { canModerate: true, muted: null },
    };
  }

  state(live: Pick<LiveClass, 'status' | 'chatLocked' | 'slowModeSeconds'>) {
    return {
      status: live.status,
      chatLocked: live.chatLocked,
      slowModeSeconds: live.slowModeSeconds,
    };
  }

  /** "SESSION" or "PERMANENT" when the student is muted for this class, else null. */
  async muteScope(userId: string, classId: string): Promise<'SESSION' | 'PERMANENT' | null> {
    const mute = await this.prisma.chatMute.findFirst({
      where: {
        userId,
        liftedAt: null,
        OR: [{ scope: 'PERMANENT' }, { scope: 'SESSION', liveClassId: classId }],
      },
      orderBy: { scope: 'desc' },
    });
    return mute?.scope ?? null;
  }

  /** Checks a student may still take part: subscribed, active, not removed. */
  async assertStudentMayJoin(userId: string, live: LiveClass): Promise<void> {
    const [user, entitled, removed] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { status: true } }),
      this.prisma.entitlement.count({
        where: { userId, courseId: live.courseId, ...activeWhere() },
      }),
      this.prisma.liveRemoval.count({ where: { liveClassId: live.id, userId } }),
    ]);
    if (!user || user.status !== 'ACTIVE' || !entitled) {
      throw ApiError.forbidden('not_entitled', 'Subscribe to the course to join its live classes.');
    }
    if (removed)
      throw ApiError.forbidden('removed', 'You were removed from this class by the moderator.');
  }

  // -------------------------------------------------------------------------
  // Sending
  // -------------------------------------------------------------------------

  async send(actor: ChatActor, input: unknown): Promise<ChatMessageView> {
    const parsed = chatMessageSchema.safeParse(input);
    if (!parsed.success)
      throw ApiError.badRequest('invalid_message', parsed.error.issues[0]!.message);
    const live = await this.prisma.liveClass.findUniqueOrThrow({ where: { id: actor.classId } });
    if (live.status === 'CANCELLED' || live.status === 'ENDED') {
      throw ApiError.conflict('chat_closed', 'This class has ended; the chat is closed.');
    }

    let body = parsed.data.body;
    if (actor.kind === 'student') {
      if (live.status !== 'LIVE')
        throw ApiError.conflict('not_live', 'The chat opens when the class starts.');
      await this.assertStudentMayJoin(actor.userId, live);
      if (await this.muteScope(actor.userId, live.id))
        throw ApiError.forbidden('muted', MUTED_MESSAGE);
      if (live.chatLocked)
        throw ApiError.forbidden('chat_locked', 'The moderator has paused the chat.');
      await this.throttle(live, actor.userId);
      const words = await this.settings.get<string[]>('chat.blockedWords', []);
      body = maskBlockedWords(body, [...DEFAULT_BLOCKED_WORDS, ...words]).body;
    }

    const message = await this.prisma.chatMessage.create({
      data: {
        liveClassId: live.id,
        body,
        ...(actor.kind === 'student' ? { userId: actor.userId } : { adminUserId: actor.adminId }),
      },
      include: authorsInclude,
    });
    const view = this.view(message);
    this.events.toClass(live.id, 'message:new', view);
    return view;
  }

  /** One message per 3 seconds per student, or the slow-mode interval when it is longer. */
  private async throttle(live: LiveClass, userId: string) {
    const seconds = Math.max(CHAT.MIN_SECONDS_BETWEEN_MESSAGES, live.slowModeSeconds);
    const key = `chat:rl:${live.id}:${userId}`;
    const ok = await this.redis.client.set(key, '1', 'EX', seconds, 'NX');
    if (!ok) {
      const ttl = Math.max(1, await this.redis.client.ttl(key));
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'too_fast',
        live.slowModeSeconds > CHAT.MIN_SECONDS_BETWEEN_MESSAGES
          ? `Slow mode is on: you can send a message every ${live.slowModeSeconds} seconds. Wait ${ttl} s.`
          : `Wait ${ttl} s before sending another message.`,
      );
    }
  }

  // -------------------------------------------------------------------------
  // Moderation (ADMIN, live.moderate)
  // -------------------------------------------------------------------------

  private async record(
    tx: Prisma.TransactionClient,
    classId: string,
    adminId: string,
    type: Prisma.ModerationActionCreateInput['type'],
    extra: {
      targetUserId?: string;
      targetMessageId?: string;
      details?: Prisma.InputJsonValue;
    } = {},
  ) {
    await tx.moderationAction.create({
      data: { liveClassId: classId, adminUserId: adminId, type, ...extra },
    });
  }

  async mute(
    adminId: string,
    classId: string,
    input: { userId: string; scope: 'SESSION' | 'PERMANENT'; reason?: string },
  ) {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.chatMute.findFirst({
        where: {
          userId: input.userId,
          liftedAt: null,
          scope: input.scope,
          ...(input.scope === 'SESSION' ? { liveClassId: classId } : {}),
        },
      });
      if (!existing) {
        await tx.chatMute.create({
          data: {
            userId: input.userId,
            scope: input.scope,
            liveClassId: input.scope === 'SESSION' ? classId : null,
            reason: input.reason ?? null,
            mutedByAdminId: adminId,
          },
        });
      }
      await this.record(tx, classId, adminId, 'MUTE', {
        targetUserId: input.userId,
        details: { scope: input.scope },
      });
    });
    const payload = { scope: input.scope, message: MUTED_MESSAGE };
    if (input.scope === 'PERMANENT') this.events.toStudent(input.userId, 'you:muted', payload);
    else this.events.toStudentInClass(classId, input.userId, 'you:muted', payload);
  }

  /** Lifts both this session's mute and any permanent mute. */
  async unmute(adminId: string, classId: string, userId: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.chatMute.updateMany({
        where: {
          userId,
          liftedAt: null,
          OR: [{ scope: 'PERMANENT' }, { scope: 'SESSION', liveClassId: classId }],
        },
        data: { liftedAt: new Date(), liftedByAdminId: adminId },
      });
      await this.record(tx, classId, adminId, 'UNMUTE', { targetUserId: userId });
    });
    this.events.toStudent(userId, 'you:unmuted', {});
  }

  async deleteMessage(adminId: string, classId: string, messageId: string) {
    await this.prisma.$transaction(async (tx) => {
      const m = await tx.chatMessage.findFirst({ where: { id: messageId, liveClassId: classId } });
      if (!m) throw new ApiError(404, 'not_found', 'That message was not found.');
      await tx.chatMessage.update({
        where: { id: m.id },
        data: { deletedAt: new Date(), deletedByAdminId: adminId, pinnedAt: null },
      });
      await this.record(tx, classId, adminId, 'DELETE_MESSAGE', {
        targetMessageId: m.id,
        targetUserId: m.userId ?? undefined,
      });
    });
    this.events.toClass(classId, 'message:deleted', { id: messageId });
  }

  /** SPEC §2.9: messages from staff can be pinned; one pinned message at a time. */
  async pin(adminId: string, classId: string, messageId: string) {
    const pinned = await this.prisma.$transaction(async (tx) => {
      const m = await tx.chatMessage.findFirst({
        where: { id: messageId, liveClassId: classId, deletedAt: null },
      });
      if (!m) throw new ApiError(404, 'not_found', 'That message was not found.');
      if (!m.adminUserId)
        throw ApiError.badRequest('not_pinnable', 'Only messages from the academy can be pinned.');
      await tx.chatMessage.updateMany({
        where: { liveClassId: classId, pinnedAt: { not: null } },
        data: { pinnedAt: null, pinnedByAdminId: null },
      });
      const updated = await tx.chatMessage.update({
        where: { id: m.id },
        data: { pinnedAt: new Date(), pinnedByAdminId: adminId },
        include: authorsInclude,
      });
      await this.record(tx, classId, adminId, 'PIN_MESSAGE', { targetMessageId: m.id });
      return updated;
    });
    this.events.toClass(classId, 'message:pinned', this.view(pinned));
  }

  async unpin(adminId: string, classId: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.chatMessage.updateMany({
        where: { liveClassId: classId, pinnedAt: { not: null } },
        data: { pinnedAt: null, pinnedByAdminId: null },
      });
      await this.record(tx, classId, adminId, 'UNPIN_MESSAGE');
    });
    this.events.toClass(classId, 'message:pinned', null);
  }

  async setSlowMode(adminId: string, classId: string, seconds: number) {
    const live = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.liveClass.update({
        where: { id: classId },
        data: { slowModeSeconds: seconds },
      });
      await this.record(tx, classId, adminId, 'SLOW_MODE', { details: { seconds } });
      return updated;
    });
    this.events.toClass(classId, 'state', this.state(live));
  }

  async setLocked(adminId: string, classId: string, locked: boolean) {
    const live = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.liveClass.update({
        where: { id: classId },
        data: { chatLocked: locked },
      });
      await this.record(tx, classId, adminId, locked ? 'LOCK_CHAT' : 'UNLOCK_CHAT');
      return updated;
    });
    this.events.toClass(classId, 'state', this.state(live));
  }

  /** Plan decision D7: removed from this class and blocked from rejoining it. */
  async remove(
    adminId: string,
    classId: string,
    input: { userId: string; reason?: string },
    livekit: LiveKitService,
  ) {
    const live = await this.prisma.$transaction(async (tx) => {
      const l = await tx.liveClass.findUniqueOrThrow({ where: { id: classId } });
      await tx.liveRemoval.upsert({
        where: { liveClassId_userId: { liveClassId: classId, userId: input.userId } },
        create: {
          liveClassId: classId,
          userId: input.userId,
          removedByAdminId: adminId,
          reason: input.reason ?? null,
        },
        update: {},
      });
      await this.record(tx, classId, adminId, 'REMOVE_FROM_SESSION', {
        targetUserId: input.userId,
      });
      return l;
    });
    this.events.toStudentInClass(classId, input.userId, 'you:removed', {
      message: 'You were removed from this class by the moderator.',
    });
    this.events.disconnectStudentFromClass(classId, input.userId);
    if (livekit.configured)
      await livekit.gateway.removeParticipant(live.roomName, `u:${input.userId}`);
  }

  /** Students who have written in this class, with their mute and removal status (for moderators). */
  async participants(classId: string) {
    const [authors, mutes, removals] = await Promise.all([
      this.prisma.chatMessage.findMany({
        where: { liveClassId: classId, userId: { not: null } },
        distinct: ['userId'],
        select: { user: { select: { id: true, fullName: true, nickname: true, email: true } } },
      }),
      this.prisma.chatMute.findMany({
        where: { liftedAt: null, OR: [{ scope: 'PERMANENT' }, { liveClassId: classId }] },
        select: { userId: true, scope: true },
      }),
      this.prisma.liveRemoval.findMany({
        where: { liveClassId: classId },
        select: { userId: true },
      }),
    ]);
    return authors
      .filter((a) => a.user)
      .map(({ user }) => ({
        userId: user!.id,
        name: displayName(user!.fullName, user!.nickname),
        fullName: user!.fullName,
        email: user!.email,
        muted: mutes.find((m) => m.userId === user!.id)?.scope ?? null,
        removed: removals.some((r) => r.userId === user!.id),
      }));
  }
}
