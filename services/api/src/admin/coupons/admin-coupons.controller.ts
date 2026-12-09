import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Prisma } from '@codeforge/db';
import { couponInputSchema } from '@codeforge/validation';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { AdminAuthGuard, RequirePermissions } from '../../admin-auth/admin-auth.guard.js';
import { ApiError } from '../../common/api-error.js';
import { istStamp, sendCsv } from '../../common/csv.js';
import { CurrentAdmin, type AdminAuth } from '../../common/request-context.js';
import { ZodPipe } from '../../common/zod.pipe.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit.service.js';
import { uuidParam } from '../common/params.js';

type CouponData = z.output<typeof couponInputSchema>;

export type CouponState = 'active' | 'scheduled' | 'expired' | 'used_up' | 'inactive';

export function couponState(
  c: {
    active: boolean;
    validFrom: Date | null;
    validUntil: Date | null;
    usageLimit: number | null;
  },
  redemptions: number,
  now = new Date(),
): CouponState {
  if (!c.active) return 'inactive';
  if (c.validUntil && c.validUntil < now) return 'expired';
  if (c.usageLimit !== null && redemptions >= c.usageLimit) return 'used_up';
  if (c.validFrom && c.validFrom > now) return 'scheduled';
  return 'active';
}

function toRow(data: CouponData) {
  return {
    code: data.code,
    description: data.description ?? null,
    type: data.type,
    value: data.type === 'FLAT' ? Math.round(data.value * 100) : data.value,
    maxDiscountPaise: data.maxDiscountRupees,
    minOrderPaise: data.minOrderRupees,
    validFrom: data.validFrom,
    validUntil: data.validUntil,
    usageLimit: data.usageLimit,
    perUserLimit: data.perUserLimit,
    firstPurchaseOnly: data.firstPurchaseOnly,
    showOnPricing: data.showOnPricing,
    appliesToAllCourses: data.appliesToAllCourses,
    active: data.active,
  };
}

/** Coupons and their usage (SPEC §3 Coupons). */
@Controller('admin/coupons')
@UseGuards(AdminAuthGuard)
export class AdminCouponsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Coupon usage report (SPEC §3): every redemption with its order and discount. */
  @Get('redemptions.csv')
  @RequirePermissions('coupons.read')
  async redemptions(@Res({ passthrough: true }) res: Response) {
    const rows = await this.prisma.couponRedemption.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50_000,
      include: {
        coupon: { select: { code: true } },
        user: { select: { fullName: true, email: true } },
        order: {
          select: {
            reference: true,
            status: true,
            totalPaise: true,
            course: { select: { title: true } },
          },
        },
      },
    });
    return sendCsv(
      res,
      'coupon-usage',
      [
        'Coupon',
        'Used (IST)',
        'Student',
        'Email',
        'Order',
        'Course',
        'Order status',
        'Discount (Rs)',
        'Order total (Rs)',
      ],
      rows.map((r) => [
        r.coupon.code,
        istStamp(r.createdAt),
        r.user.fullName,
        r.user.email,
        r.order.reference,
        r.order.course.title,
        r.order.status,
        (r.discountPaise / 100).toFixed(2),
        (r.order.totalPaise / 100).toFixed(2),
      ]),
    );
  }

  @Get()
  @RequirePermissions('coupons.read')
  async list() {
    const coupons = await this.prisma.coupon.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        courses: { include: { course: { select: { id: true, title: true } } } },
        redemptions: { select: { discountPaise: true } },
      },
    });
    return {
      coupons: coupons.map(({ courses, redemptions, ...c }) => ({
        ...c,
        courses: courses.map((cc) => cc.course),
        redemptionCount: redemptions.length,
        totalDiscountPaise: redemptions.reduce((sum, r) => sum + r.discountPaise, 0),
        state: couponState(c, redemptions.length),
      })),
    };
  }

  @Post()
  @RequirePermissions('coupons.write')
  async create(
    @Body(new ZodPipe(couponInputSchema)) body: CouponData,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const coupon = await this.save(() =>
      this.prisma.coupon.create({
        data: {
          ...toRow(body),
          createdByAdminId: auth.admin.id,
          courses: body.appliesToAllCourses
            ? undefined
            : { create: body.courseIds.map((courseId) => ({ courseId })) },
        },
      }),
    );
    await this.audit.record(auth, req, {
      action: 'coupon.create',
      entityType: 'Coupon',
      entityId: coupon.id,
      after: coupon,
    });
    return coupon;
  }

  @Patch(':id')
  @RequirePermissions('coupons.write')
  async update(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(couponInputSchema)) body: CouponData,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.prisma.coupon.findUnique({
      where: { id },
      include: { courses: true, _count: { select: { redemptions: true } } },
    });
    if (!before) throw new ApiError(404, 'not_found', 'That coupon was not found.');
    if (before._count.redemptions > 0 && (before.code !== body.code || before.type !== body.type)) {
      throw ApiError.conflict(
        'coupon_used',
        'This coupon has been used, so its code and type cannot change.',
      );
    }
    const after = await this.save(() =>
      this.prisma.$transaction(async (tx) => {
        await tx.couponCourse.deleteMany({ where: { couponId: id } });
        return tx.coupon.update({
          where: { id },
          data: {
            ...toRow(body),
            courses: body.appliesToAllCourses
              ? undefined
              : { create: body.courseIds.map((courseId) => ({ courseId })) },
          },
          include: { courses: true },
        });
      }),
    );
    await this.audit.record(auth, req, {
      action: 'coupon.update',
      entityType: 'Coupon',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('coupons.write')
  async remove(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.prisma.coupon.findUnique({
      where: { id },
      include: { _count: { select: { redemptions: true, orders: true } } },
    });
    if (!before) throw new ApiError(404, 'not_found', 'That coupon was not found.');
    if (before._count.redemptions || before._count.orders) {
      throw ApiError.conflict(
        'coupon_used',
        'This coupon has been used on orders. Turn it off instead of deleting it.',
      );
    }
    await this.prisma.coupon.delete({ where: { id } });
    await this.audit.record(auth, req, {
      action: 'coupon.delete',
      entityType: 'Coupon',
      entityId: id,
      before,
    });
  }

  private async save<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw ApiError.conflict('code_taken', 'A coupon with that code already exists.', {
          code: 'A coupon with that code already exists.',
        });
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw ApiError.badRequest('unknown_course', 'One of the chosen courses no longer exists.', {
          courseIds: 'Choose the courses again.',
        });
      }
      throw error;
    }
  }
}
