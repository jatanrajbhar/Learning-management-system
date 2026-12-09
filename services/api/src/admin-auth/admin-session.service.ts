import { Inject, Injectable } from '@nestjs/common';
import type { ApiEnv } from '@codeforge/validation';
import { randomToken, sha256Hex } from '../common/crypto.js';
import { API_ENV } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';

/** totp: password accepted, code required · enrol: password accepted, TOTP not set up yet · complete: signed in. */
export type MfaState = 'totp' | 'enrol' | 'complete';

export interface AdminSession {
  sessionId: string;
  adminId: string;
  mfa: MfaState;
  /** Encrypted TOTP secret offered during enrolment, saved to the account only once a code is confirmed. */
  pendingSecretSealed?: string;
  totpFailures: number;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
}

/** Time allowed between the password step and the TOTP step. */
export const PENDING_SECONDS = 10 * 60;
export const ADMIN_IDLE_SECONDS = 2 * 3600;
export const ADMIN_ABSOLUTE_SECONDS = 12 * 3600;

const key = (hash: string) => `sess:admin:${hash}`;

@Injectable()
export class AdminSessionService {
  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  get cookieSecure(): boolean {
    return this.env.NODE_ENV === 'production';
  }

  async create(input: {
    adminId: string;
    mfa: MfaState;
    ip: string;
    userAgent: string | undefined;
  }) {
    const token = randomToken();
    const hash = sha256Hex(token);
    const now = Date.now();
    const expiresAt =
      now + (input.mfa === 'complete' ? ADMIN_ABSOLUTE_SECONDS : PENDING_SECONDS) * 1000;
    const row = await this.prisma.adminSession.create({
      data: {
        adminUserId: input.adminId,
        sessionHash: hash,
        ipAddress: input.ip,
        userAgent: input.userAgent ?? null,
        expiresAt: new Date(expiresAt),
      },
    });
    const session: AdminSession = {
      sessionId: row.id,
      adminId: input.adminId,
      mfa: input.mfa,
      totpFailures: 0,
      createdAt: now,
      lastSeenAt: now,
      expiresAt,
    };
    await this.write(hash, session);
    return { token, session };
  }

  async get(token: string | undefined): Promise<AdminSession | null> {
    if (!token || token.length > 200) return null;
    const hash = sha256Hex(token);
    const raw = await this.redis.client.get(key(hash));
    if (!raw) return null;
    const session = JSON.parse(raw) as AdminSession;
    const now = Date.now();
    if (now >= session.expiresAt) {
      await this.revoke(session.sessionId);
      return null;
    }
    if (session.mfa === 'complete' && now - session.lastSeenAt > 60_000) {
      session.lastSeenAt = now;
      await this.write(hash, session);
    }
    return session;
  }

  async save(token: string, session: AdminSession): Promise<void> {
    await this.write(sha256Hex(token), session);
  }

  async revoke(sessionId: string): Promise<void> {
    const row = await this.prisma.adminSession.findUnique({ where: { id: sessionId } });
    if (!row) return;
    await this.redis.client.del(key(row.sessionHash));
    if (!row.revokedAt) {
      await this.prisma.adminSession.update({
        where: { id: sessionId },
        data: { revokedAt: new Date() },
      });
    }
  }

  async revokeAll(adminId: string): Promise<void> {
    const rows = await this.prisma.adminSession.findMany({
      where: { adminUserId: adminId, revokedAt: null },
    });
    if (rows.length === 0) return;
    await this.redis.client.del(...rows.map((r) => key(r.sessionHash)));
    await this.prisma.adminSession.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: { revokedAt: new Date() },
    });
  }

  private async write(hash: string, session: AdminSession): Promise<void> {
    const remaining = session.expiresAt - Date.now();
    const ttl =
      session.mfa === 'complete' ? Math.min(ADMIN_IDLE_SECONDS * 1000, remaining) : remaining;
    await this.redis.client.set(key(hash), JSON.stringify(session), 'PX', Math.max(1, ttl));
  }
}
