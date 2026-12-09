import { Injectable, Logger } from '@nestjs/common';
import type { Order, Prisma, ReferralRewardRule } from '@codeforge/db';
import { randomBytes } from 'node:crypto';
import { Clock } from '../common/clock.js';
import { activeWhere } from '../commerce/entitlement.service.js';
import { PrismaService } from '../database/prisma.service.js';

const DAY_MS = 86_400_000;

type RewardConfig = {
  percentOff?: number;
  validDays?: number;
  amountPaise?: number;
  extensionDays?: number;
};

/**
 * Referrals (SPEC §2.11). Attribution is recorded at registration (one referrer per student,
 * flagged when the referee shares the referrer's mobile or device). This service moves a referral
 * to SUBSCRIBED on the referee's first paid order and applies any enabled reward rules. Rules are
 * not decided yet, so every rule starts disabled and nothing is rewarded until ADMIN enables one.
 */
@Injectable()
export class ReferralService {
  private readonly logger = new Logger(ReferralService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  /**
   * Inside the payment transaction. Only paid orders qualify (a 100% coupon does not), so free
   * access cannot be used to collect rewards.
   */
  async onOrderPaid(tx: Prisma.TransactionClient, order: Order): Promise<void> {
    if (order.totalPaise <= 0) return;
    const referral = await tx.referral.findUnique({ where: { refereeId: order.userId } });
    if (!referral || referral.status !== 'REGISTERED') return;
    const now = new Date(this.clock.now());
    await tx.referral.update({
      where: { id: referral.id },
      data: { status: 'SUBSCRIBED', subscribedAt: now, qualifyingOrderId: order.id },
    });

    const rules = await tx.referralRewardRule.findMany({
      where: {
        enabled: true,
        AND: [
          { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
          { OR: [{ validUntil: null }, { validUntil: { gt: now } }] },
        ],
      },
    });
    for (const rule of rules) {
      const recipients =
        rule.recipient === 'BOTH'
          ? [referral.referrerId, referral.refereeId]
          : [rule.recipient === 'REFERRER' ? referral.referrerId : referral.refereeId];
      for (const recipientUserId of recipients) {
        const reward = await tx.referralReward.create({
          data: { referralId: referral.id, ruleId: rule.id, recipientUserId },
        });
        // Flagged referrals (same mobile or device) wait for an admin to review them.
        if (!referral.flagged)
          await this.issue(tx, reward.id, rule, recipientUserId, order.courseId);
      }
    }
  }

  /**
   * Gives a reward. Access extensions and discount coupons are automatic; cashback has no
   * wallet to pay into, so it stays PENDING until an admin marks it paid.
   */
  async issue(
    tx: Prisma.TransactionClient,
    rewardId: string,
    rule: ReferralRewardRule,
    userId: string,
    courseId: string,
  ) {
    const config = rule.config as RewardConfig;
    const now = new Date(this.clock.now());
    if (rule.rewardType === 'ACCESS_EXTENSION') {
      const entitlement = await tx.entitlement.findFirst({
        where: { userId, courseId, ...activeWhere(now) },
        orderBy: { validUntil: 'desc' },
      });
      if (!entitlement) return; // Nothing to extend yet; stays pending for an admin.
      const validUntil = new Date(
        entitlement.validUntil.getTime() + (config.extensionDays ?? 0) * DAY_MS,
      );
      await tx.entitlement.update({ where: { id: entitlement.id }, data: { validUntil } });
      await tx.referralReward.update({
        where: { id: rewardId },
        data: {
          status: 'ISSUED',
          issuedAt: now,
          details: { entitlementId: entitlement.id, extendedTo: validUntil.toISOString() },
        },
      });
    } else if (rule.rewardType === 'DISCOUNT_COUPON') {
      const code = `REF-${randomBytes(4).toString('hex').toUpperCase()}`;
      await tx.coupon.create({
        data: {
          code,
          description: `Referral reward (${rule.name})`,
          type: 'PERCENT',
          value: config.percentOff ?? 10,
          usageLimit: 1,
          perUserLimit: 1,
          appliesToAllCourses: true,
          validUntil: new Date(now.getTime() + (config.validDays ?? 30) * DAY_MS),
        },
      });
      await tx.referralReward.update({
        where: { id: rewardId },
        data: { status: 'ISSUED', issuedAt: now, details: { couponCode: code } },
      });
    }
  }

  /** A fully refunded qualifying order voids the referral; pending rewards are cancelled. */
  async onOrderRefunded(tx: Prisma.TransactionClient, orderId: string): Promise<void> {
    const referral = await tx.referral.findFirst({
      where: { qualifyingOrderId: orderId, status: 'SUBSCRIBED' },
    });
    if (!referral) return;
    await tx.referral.update({ where: { id: referral.id }, data: { status: 'VOID' } });
    await tx.referralReward.updateMany({
      where: { referralId: referral.id, status: 'PENDING' },
      data: { status: 'CANCELLED' },
    });
    this.logger.log(`Referral ${referral.id} voided after refund of order ${orderId}`);
  }

  /** The student's referral page (SPEC §2.11): code, link, count and status. */
  async forStudent(userId: string, learnUrl: string) {
    const [user, referrals, rewards] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { referralCode: true } }),
      this.prisma.referral.findMany({
        where: { referrerId: userId },
        orderBy: { createdAt: 'desc' },
        include: { referee: { select: { fullName: true, nickname: true } } },
      }),
      this.prisma.referralReward.findMany({
        where: { recipientUserId: userId },
        orderBy: { createdAt: 'desc' },
        include: { rule: { select: { name: true, rewardType: true } } },
      }),
    ]);
    return {
      code: user.referralCode,
      link: `${learnUrl}/register?ref=${user.referralCode}`,
      referrals,
      rewards,
    };
  }
}
