import { Injectable } from '@nestjs/common';
import type { Coupon } from '@codeforge/db';
import { checkCoupon, type CouponCheck, type CouponRecord } from '@codeforge/validation';
import { PrismaService } from '../database/prisma.service.js';

export interface CouponWithUsage {
  coupon: Coupon;
  record: CouponRecord;
  redemptionCount: number;
}

/**
 * Loads coupons with their usage and applies the eligibility rules in @codeforge/validation.
 * Used by the public pricing page (course rules only) and by checkout (also per-student rules).
 */
@Injectable()
export class CouponService {
  constructor(private readonly prisma: PrismaService) {}

  async findByCode(code: string): Promise<CouponWithUsage | null> {
    const coupon = await this.prisma.coupon.findUnique({
      where: { code },
      include: {
        courses: { select: { courseId: true } },
        _count: { select: { redemptions: true } },
      },
    });
    if (!coupon) return null;
    const { courses, _count, ...rest } = coupon;
    return {
      coupon: rest,
      redemptionCount: _count.redemptions,
      record: {
        type: coupon.type,
        value: coupon.value,
        maxDiscountPaise: coupon.maxDiscountPaise,
        active: coupon.active,
        validFrom: coupon.validFrom,
        validUntil: coupon.validUntil,
        minOrderPaise: coupon.minOrderPaise,
        usageLimit: coupon.usageLimit,
        perUserLimit: coupon.perUserLimit,
        firstPurchaseOnly: coupon.firstPurchaseOnly,
        appliesToAllCourses: coupon.appliesToAllCourses,
        courseIds: courses.map((c) => c.courseId),
      },
    };
  }

  check(
    found: CouponWithUsage,
    course: { id: string; pricePaise: number },
    now = new Date(),
    student: { userRedemptionCount: number; isFirstPurchase: boolean } | null = null,
  ): CouponCheck {
    return checkCoupon(found.record, {
      now,
      courseId: course.id,
      listPricePaise: course.pricePaise,
      redemptionCount: found.redemptionCount,
      ...(student ?? {}),
    });
  }
}
