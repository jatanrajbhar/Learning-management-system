import { Injectable } from '@nestjs/common';
import type { Prisma } from '@codeforge/db';
import type { Request } from 'express';
import { clientInfo } from '../common/http.js';
import type { AdminAuth } from '../common/request-context.js';
import { PrismaService } from '../database/prisma.service.js';

type Json = Prisma.InputJsonValue;

/** Never write secrets into the audit trail. */
const REDACT = new Set([
  'passwordHash',
  'totpSecretEnc',
  'recoveryCodeHashes',
  'tokenHash',
  'sessionHash',
]);

function clean(value: unknown): Json | undefined {
  if (value === undefined || value === null) return undefined;
  return JSON.parse(
    JSON.stringify(value, (key, v: unknown) =>
      REDACT.has(key) ? '[redacted]' : typeof v === 'bigint' ? String(v) : v,
    ),
  ) as Json;
}

/** Records every admin action (SPEC §3 "full audit log of every admin action"). */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(
    auth: AdminAuth,
    req: Request,
    entry: {
      action: string;
      entityType: string;
      entityId?: string | null;
      before?: unknown;
      after?: unknown;
    },
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const { ip, userAgent } = clientInfo(req);
    const before = clean(entry.before);
    const after = clean(entry.after);
    await (tx ?? this.prisma).auditLog.create({
      data: {
        adminUserId: auth.admin.id,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        ...(before !== undefined ? { before } : {}),
        ...(after !== undefined ? { after } : {}),
        ipAddress: ip,
        userAgent: userAgent ?? null,
      },
    });
  }
}
