import { Inject, Injectable } from '@nestjs/common';
import { AUTH, type ApiEnv } from '@codeforge/validation';
import { randomToken, sha256Hex } from '../common/crypto.js';
import { describeUserAgent } from '../common/http.js';
import { API_ENV } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';

export interface StudentSession {
  /** UserSession.id */
  sessionId: string;
  userId: string;
  rememberMe: boolean;
  createdAt: number;
  lastSeenAt: number;
  /** Absolute expiry (epoch ms). */
  expiresAt: number;
}

export const IDLE_SECONDS = AUTH.SESSION_IDLE_HOURS * 3600;
export const ABSOLUTE_SECONDS = AUTH.REMEMBER_ME_DAYS * 86400;
/** Refresh Redis TTL / lastSeenAt at most this often. */
const TOUCH_EVERY_MS = 60_000;
const DB_TOUCH_EVERY_MS = 5 * 60_000;

const key = (hash: string) => `sess:student:${hash}`;

/**
 * Server-side student sessions (SPEC §2.1).
 * - "Remember me": persistent cookie, session lives 30 days.
 * - Otherwise: browser-session cookie and a 12-hour idle timeout (sliding), capped at 30 days.
 * Redis holds the live session; UserSession mirrors it for the device limit and session list.
 */
@Injectable()
export class StudentSessionService {
  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  async create(input: {
    userId: string;
    rememberMe: boolean;
    deviceHash: string | null;
    ip: string;
    userAgent: string | undefined;
  }): Promise<{ token: string; session: StudentSession }> {
    const token = randomToken();
    const hash = sha256Hex(token);
    const now = Date.now();
    const expiresAt = now + ABSOLUTE_SECONDS * 1000;
    const row = await this.prisma.userSession.create({
      data: {
        userId: input.userId,
        sessionHash: hash,
        rememberMe: input.rememberMe,
        deviceHash: input.deviceHash,
        deviceLabel: describeUserAgent(input.userAgent),
        userAgent: input.userAgent ?? null,
        ipAddress: input.ip,
        expiresAt: new Date(expiresAt),
      },
    });
    const session: StudentSession = {
      sessionId: row.id,
      userId: input.userId,
      rememberMe: input.rememberMe,
      createdAt: now,
      lastSeenAt: now,
      expiresAt,
    };
    await this.write(hash, session);
    return { token, session };
  }

  /** Resolve a cookie token to a live session, sliding the idle timeout. */
  async get(token: string | undefined): Promise<StudentSession | null> {
    if (!token || token.length > 200) return null;
    const hash = sha256Hex(token);
    const raw = await this.redis.client.get(key(hash));
    if (!raw) return null;
    const session = JSON.parse(raw) as StudentSession;
    const now = Date.now();
    if (now >= session.expiresAt) {
      await this.revoke(session.sessionId, 'expired');
      return null;
    }
    if (now - session.lastSeenAt > TOUCH_EVERY_MS) {
      const previous = session.lastSeenAt;
      session.lastSeenAt = now;
      await this.write(hash, session);
      if (now - previous > DB_TOUCH_EVERY_MS) {
        void this.prisma.userSession
          .update({ where: { id: session.sessionId }, data: { lastSeenAt: new Date(now) } })
          .catch(() => undefined);
      }
    }
    return session;
  }

  async revoke(sessionId: string, reason: string): Promise<void> {
    const row = await this.prisma.userSession.findUnique({ where: { id: sessionId } });
    if (!row) return;
    await this.redis.client.del(key(row.sessionHash));
    if (!row.revokedAt) {
      await this.prisma.userSession.update({
        where: { id: sessionId },
        data: { revokedAt: new Date(), revokedReason: reason },
      });
    }
  }

  /** Sign out everywhere (optionally keeping the current session). Returns the number revoked. */
  async revokeAll(userId: string, reason: string, exceptSessionId?: string): Promise<number> {
    const rows = await this.prisma.userSession.findMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
    });
    if (rows.length === 0) return 0;
    await this.redis.client.del(...rows.map((r) => key(r.sessionHash)));
    await this.prisma.userSession.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    return rows.length;
  }

  /** Sessions that are still alive in Redis. Rows whose Redis key has gone (idle timeout) are closed. */
  async listActive(userId: string) {
    const rows = await this.prisma.userSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'asc' },
    });
    if (rows.length === 0) return [];
    const exists = await this.redis.client.mget(...rows.map((r) => key(r.sessionHash)));
    const dead = rows.filter((_, i) => exists[i] === null);
    if (dead.length) {
      await this.prisma.userSession.updateMany({
        where: { id: { in: dead.map((r) => r.id) } },
        data: { revokedAt: new Date(), revokedReason: 'idle_timeout' },
      });
    }
    return rows.filter((_, i) => exists[i] !== null);
  }

  /**
   * Device limit (SPEC §2.1): make room for one new session by signing out the oldest ones.
   * Returns how many sessions were signed out.
   */
  async makeRoom(userId: string, maxActive: number): Promise<number> {
    const active = await this.listActive(userId);
    const excess = active.length - Math.max(1, maxActive) + 1;
    if (excess <= 0) return 0;
    for (const row of active.slice(0, excess)) await this.revoke(row.id, 'device_limit');
    return excess;
  }

  /** Whether this device has been used to sign in to this account before. */
  async isKnownDevice(userId: string, deviceHash: string): Promise<boolean> {
    const seen = await this.prisma.userSession.findFirst({
      where: { userId, deviceHash },
      select: { id: true },
    });
    return Boolean(seen);
  }

  get cookieSecure(): boolean {
    return this.env.NODE_ENV === 'production';
  }

  private async write(hash: string, session: StudentSession): Promise<void> {
    if (session.rememberMe) {
      await this.redis.client.set(key(hash), JSON.stringify(session), 'PXAT', session.expiresAt);
    } else {
      const ttl = Math.min(IDLE_SECONDS * 1000, session.expiresAt - Date.now());
      await this.redis.client.set(key(hash), JSON.stringify(session), 'PX', Math.max(1, ttl));
    }
  }
}
