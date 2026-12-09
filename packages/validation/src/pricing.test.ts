import { describe, expect, it } from 'vitest';
import {
  checkCoupon,
  computeDiscount,
  computePrice,
  formatInr,
  taxableFromInclusive,
  taxModeFor,
  type CouponRecord,
} from './pricing.js';

const GST = 1800;

describe('GST maths', () => {
  it('inclusive price, no coupon: the total is exactly the list price (inter-state)', () => {
    const p = computePrice({
      listPricePaise: 1_499_900,
      priceIncludesGst: true,
      gstRateBps: GST,
      taxMode: 'INTER_STATE',
    });
    expect(p.totalPaise).toBe(1_499_900);
    expect(p.taxablePaise + p.igstPaise).toBe(1_499_900);
    // 14,999 ÷ 1.18 = 12,711.0169… → GST 2,287.98
    expect(p.taxablePaise).toBe(1_271_102);
    expect(p.igstPaise).toBe(228_798);
    expect(p.cgstPaise + p.sgstPaise).toBe(0);
  });

  it('inclusive price, no coupon: intra-state splits CGST and SGST equally and still totals the list price', () => {
    const p = computePrice({
      listPricePaise: 1_499_900,
      priceIncludesGst: true,
      gstRateBps: GST,
      taxMode: 'INTRA_STATE',
    });
    expect(p.cgstPaise).toBe(p.sgstPaise);
    expect(p.igstPaise).toBe(0);
    expect(p.totalPaise).toBe(1_499_900);
    expect(p.taxablePaise + p.cgstPaise + p.sgstPaise).toBe(1_499_900);
  });

  it('exclusive price adds GST on top', () => {
    const p = computePrice({
      listPricePaise: 1_000_000,
      priceIncludesGst: false,
      gstRateBps: GST,
      taxMode: 'INTER_STATE',
    });
    expect(p.taxablePaise).toBe(1_000_000);
    expect(p.igstPaise).toBe(180_000);
    expect(p.totalPaise).toBe(1_180_000);
  });

  it('computes the taxable value inside an inclusive amount', () => {
    expect(taxableFromInclusive(118_000, GST)).toBe(100_000);
    expect(taxableFromInclusive(100, GST)).toBe(85); // 84.75 → 85
  });

  it('zero-rated supplies have no tax', () => {
    const p = computePrice({
      listPricePaise: 50_000,
      priceIncludesGst: true,
      gstRateBps: 0,
      taxMode: 'INTRA_STATE',
    });
    expect(p).toMatchObject({ taxablePaise: 50_000, gstPaise: 0, totalPaise: 50_000 });
  });

  it('chooses the tax mode from the two states', () => {
    expect(taxModeFor('27', '27')).toBe('INTRA_STATE');
    expect(taxModeFor('27', '07')).toBe('INTER_STATE');
  });

  it('rejects invalid input', () => {
    expect(() =>
      computePrice({
        listPricePaise: 10.5,
        priceIncludesGst: true,
        gstRateBps: GST,
        taxMode: 'INTER_STATE',
      }),
    ).toThrow();
    expect(() =>
      computePrice({
        listPricePaise: 100,
        priceIncludesGst: true,
        gstRateBps: -1,
        taxMode: 'INTER_STATE',
      }),
    ).toThrow();
  });
});

describe('coupon maths', () => {
  it('a percentage coupon reduces the taxable value, and GST is charged on the reduced value', () => {
    const p = computePrice({
      listPricePaise: 1_000_000,
      priceIncludesGst: false,
      gstRateBps: GST,
      taxMode: 'INTER_STATE',
      coupon: { type: 'PERCENT', value: 20 },
    });
    expect(p.discountPaise).toBe(200_000);
    expect(p.taxablePaise).toBe(800_000);
    expect(p.igstPaise).toBe(144_000);
    expect(p.totalPaise).toBe(944_000);
  });

  it('applies the percentage to the taxable value of an inclusive price', () => {
    const p = computePrice({
      listPricePaise: 1_499_900,
      priceIncludesGst: true,
      gstRateBps: GST,
      taxMode: 'INTER_STATE',
      coupon: { type: 'PERCENT', value: 20, maxDiscountPaise: 300_000 },
    });
    expect(p.baseTaxablePaise).toBe(1_271_102);
    expect(p.discountPaise).toBe(254_220); // 20% of 12,711.02
    expect(p.taxablePaise).toBe(1_016_882);
    expect(p.igstPaise).toBe(183_039); // 18% of 10,168.82 = 1,830.3876
    expect(p.totalPaise).toBe(1_199_921);
  });

  it('caps a percentage discount at the coupon maximum', () => {
    expect(
      computeDiscount({ type: 'PERCENT', value: 50, maxDiscountPaise: 300_000 }, 1_271_102),
    ).toBe(300_000);
  });

  it('a flat coupon takes a fixed amount off the taxable value', () => {
    const p = computePrice({
      listPricePaise: 1_180_000,
      priceIncludesGst: true,
      gstRateBps: GST,
      taxMode: 'INTRA_STATE',
      coupon: { type: 'FLAT', value: 100_000 },
    });
    expect(p.baseTaxablePaise).toBe(1_000_000);
    expect(p.taxablePaise).toBe(900_000);
    expect(p.cgstPaise).toBe(81_000);
    expect(p.sgstPaise).toBe(81_000);
    expect(p.totalPaise).toBe(1_062_000);
  });

  it('never discounts below zero, and a 100% coupon makes the order free', () => {
    expect(computeDiscount({ type: 'FLAT', value: 5_000_000 }, 1_000_000)).toBe(1_000_000);
    const free = computePrice({
      listPricePaise: 1_499_900,
      priceIncludesGst: true,
      gstRateBps: GST,
      taxMode: 'INTER_STATE',
      coupon: { type: 'PERCENT', value: 100 },
    });
    expect(free).toMatchObject({ taxablePaise: 0, gstPaise: 0, totalPaise: 0 });
  });

  it('rejects malformed coupons', () => {
    expect(() => computeDiscount({ type: 'PERCENT', value: 0 }, 1000)).toThrow();
    expect(() => computeDiscount({ type: 'PERCENT', value: 101 }, 1000)).toThrow();
    expect(() => computeDiscount({ type: 'FLAT', value: -1 }, 1000)).toThrow();
  });
});

describe('coupon eligibility', () => {
  const now = new Date('2026-11-21T10:00:00Z');
  const base: CouponRecord = {
    type: 'PERCENT',
    value: 20,
    maxDiscountPaise: null,
    active: true,
    validFrom: new Date('2026-11-01T00:00:00Z'),
    validUntil: new Date('2026-12-31T23:59:59Z'),
    minOrderPaise: null,
    usageLimit: 100,
    perUserLimit: 1,
    firstPurchaseOnly: false,
    appliesToAllCourses: false,
    courseIds: ['course-a'],
  };
  const ctx = { now, courseId: 'course-a', listPricePaise: 1_499_900, redemptionCount: 0 };

  it('accepts a valid coupon', () => {
    expect(checkCoupon(base, ctx)).toEqual({ ok: true });
  });

  it.each([
    ['inactive', { active: false }, {}],
    ['not_started', { validFrom: new Date('2026-12-01T00:00:00Z') }, {}],
    ['expired', { validUntil: new Date('2026-11-20T00:00:00Z') }, {}],
    ['not_for_course', {}, { courseId: 'course-b' }],
    ['min_order', { minOrderPaise: 2_000_000 }, {}],
    ['usage_limit', {}, { redemptionCount: 100 }],
    ['per_user_limit', {}, { userRedemptionCount: 1 }],
    ['first_purchase_only', { firstPurchaseOnly: true }, { isFirstPurchase: false }],
  ] as const)('rejects: %s', (reason, couponPatch, ctxPatch) => {
    const result = checkCoupon({ ...base, ...couponPatch }, { ...ctx, ...ctxPatch });
    expect(result).toMatchObject({ ok: false, reason });
  });

  it('applies to every course when configured so', () => {
    expect(
      checkCoupon(
        { ...base, appliesToAllCourses: true, courseIds: [] },
        { ...ctx, courseId: 'course-z' },
      ).ok,
    ).toBe(true);
  });

  it('skips per-student checks when the student is unknown (public pricing page)', () => {
    expect(checkCoupon({ ...base, firstPurchaseOnly: true }, ctx).ok).toBe(true);
  });

  it('states the minimum order in rupees', () => {
    const result = checkCoupon({ ...base, minOrderPaise: 2_000_000 }, ctx);
    expect(result.ok === false && result.message).toBe(
      'This coupon needs an order of at least ₹20,000.',
    );
  });
});

describe('formatInr', () => {
  it('uses Indian digit grouping and shows paise only when present', () => {
    expect(formatInr(1_499_900)).toBe('₹14,999');
    expect(formatInr(1_199_921)).toBe('₹11,999.21');
    expect(formatInr(10_000_000)).toBe('₹1,00,000');
  });
});
