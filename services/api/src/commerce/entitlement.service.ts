import { Injectable } from '@nestjs/common';
import type { Entitlement, Prisma } from '@codeforge/db';
import { ApiError } from '../common/api-error.js';
import { PrismaService } from '../database/prisma.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Renewal opens this many days before the current access ends. */
export const RENEWAL_WINDOW_DAYS = 30;

/** The where-clause for "access is valid right now" (SPEC §2.2). */
export function activeWhere(now = new Date()): Prisma.EntitlementWhereInput {
  return { revokedAt: null, validFrom: { lte: now }, validUntil: { gt: now } };
}

/**
 * Access to course content. The Entitlement table is the single source of truth: a payment,
 * an admin grant or a 100% coupon each create a row; refunds and admins revoke it.
 */
@Injectable()
export class EntitlementService {
  constructor(private readonly prisma: PrismaService) {}

  /** The entitlement that gives access now, if any (the one lasting longest). */
  active(userId: string, courseId: string, now = new Date()): Promise<Entitlement | null> {
    return this.prisma.entitlement.findFirst({
      where: { userId, courseId, ...activeWhere(now) },
      orderBy: { validUntil: 'desc' },
    });
  }

  /** Throws 403 not_entitled unless the student has access to the course now. */
  async assertActive(userId: string, courseId: string): Promise<Entitlement> {
    const entitlement = await this.active(userId, courseId);
    if (!entitlement) {
      throw ApiError.forbidden(
        'not_entitled',
        'Subscribe to this course to open its videos, study PDFs and tests.',
      );
    }
    return entitlement;
  }

  /** Every course the student can open now, with the date access ends (the latest, if several). */
  async activeCourses(userId: string): Promise<Map<string, Date>> {
    const rows = await this.prisma.entitlement.findMany({
      where: { userId, ...activeWhere() },
      select: { courseId: true, validUntil: true },
    });
    const map = new Map<string, Date>();
    for (const r of rows) {
      const current = map.get(r.courseId);
      if (!current || r.validUntil > current) map.set(r.courseId, r.validUntil);
    }
    return map;
  }

  /**
   * Access period for a new purchase. A renewal bought while access is still running starts
   * when the current access ends, so no paid days are lost; otherwise it starts now.
   */
  async periodFor(
    tx: Prisma.TransactionClient,
    userId: string,
    courseId: string,
    validityDays: number,
    now = new Date(),
  ): Promise<{ validFrom: Date; validUntil: Date }> {
    const latest = await tx.entitlement.findFirst({
      where: { userId, courseId, revokedAt: null, validUntil: { gt: now } },
      orderBy: { validUntil: 'desc' },
    });
    const validFrom = latest ? latest.validUntil : now;
    return { validFrom, validUntil: new Date(validFrom.getTime() + validityDays * DAY_MS) };
  }

  /** Whether a student may buy (or renew) the course now. */
  async canPurchase(userId: string, courseId: string, now = new Date()): Promise<boolean> {
    const latest = await this.prisma.entitlement.findFirst({
      where: { userId, courseId, revokedAt: null, validUntil: { gt: now } },
      orderBy: { validUntil: 'desc' },
    });
    if (!latest) return true;
    return latest.validUntil.getTime() - now.getTime() <= RENEWAL_WINDOW_DAYS * DAY_MS;
  }
}
