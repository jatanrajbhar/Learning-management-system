/**
 * Price, coupon and GST maths (SPEC §2.13). Pure functions in integer paise, shared by the
 * pricing page, checkout and invoices so every surface shows the same numbers.
 *
 * Rules
 * - A coupon reduces the taxable value; GST is computed on the discounted taxable value.
 * - GST-inclusive list prices are first converted to their taxable value.
 * - With an inclusive price and no discount, the total is exactly the list price: GST is
 *   rounded to the paisa and the taxable value absorbs any rounding difference.
 * - CGST and SGST are each half the rate, rounded separately; IGST is the full rate.
 *
 * To be reviewed by the firm's GST professional.
 */

export type CouponKind = 'PERCENT' | 'FLAT';
export type TaxMode = 'INTRA_STATE' | 'INTER_STATE';

export interface CouponTerms {
  type: CouponKind;
  /** PERCENT: whole percent (1–100). FLAT: paise. */
  value: number;
  maxDiscountPaise?: number | null;
}

export interface PriceInput {
  listPricePaise: number;
  priceIncludesGst: boolean;
  /** 1800 = 18% */
  gstRateBps: number;
  coupon?: CouponTerms | null;
  taxMode: TaxMode;
}

export interface PriceBreakup {
  listPricePaise: number;
  priceIncludesGst: boolean;
  gstRateBps: number;
  taxMode: TaxMode;
  /** Taxable value before any discount. */
  baseTaxablePaise: number;
  discountPaise: number;
  /** Taxable value after the discount (the GST base). */
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  gstPaise: number;
  totalPaise: number;
}

/** Round half away from zero for non-negative values (avoids float drift on .5). */
function roundPaise(value: number): number {
  return Math.floor(value + 0.5 + 1e-9);
}

function assertMoney(name: string, value: number) {
  if (!Number.isInteger(value) || value < 0)
    throw new Error(`${name} must be a non-negative integer (paise).`);
}

/** Taxable value contained in a GST-inclusive amount. */
export function taxableFromInclusive(inclusivePaise: number, gstRateBps: number): number {
  return roundPaise((inclusivePaise * 10_000) / (10_000 + gstRateBps));
}

/** Discount on a taxable value. Never more than the taxable value itself. */
export function computeDiscount(
  coupon: CouponTerms | null | undefined,
  baseTaxablePaise: number,
): number {
  if (!coupon) return 0;
  let discount: number;
  if (coupon.type === 'PERCENT') {
    if (coupon.value <= 0 || coupon.value > 100) throw new Error('Percent coupons must be 1–100.');
    discount = roundPaise((baseTaxablePaise * coupon.value) / 100);
  } else {
    assertMoney('Flat coupon value', coupon.value);
    discount = coupon.value;
  }
  if (coupon.maxDiscountPaise !== null && coupon.maxDiscountPaise !== undefined) {
    discount = Math.min(discount, coupon.maxDiscountPaise);
  }
  return Math.min(discount, baseTaxablePaise);
}

function taxesOn(taxablePaise: number, gstRateBps: number, taxMode: TaxMode) {
  if (taxMode === 'INTRA_STATE') {
    const half = roundPaise((taxablePaise * gstRateBps) / 2 / 10_000);
    return { cgstPaise: half, sgstPaise: half, igstPaise: 0 };
  }
  return {
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: roundPaise((taxablePaise * gstRateBps) / 10_000),
  };
}

export function computePrice(input: PriceInput): PriceBreakup {
  assertMoney('List price', input.listPricePaise);
  if (!Number.isInteger(input.gstRateBps) || input.gstRateBps < 0 || input.gstRateBps > 10_000) {
    throw new Error('GST rate must be 0–10000 basis points.');
  }

  const baseTaxablePaise = input.priceIncludesGst
    ? taxableFromInclusive(input.listPricePaise, input.gstRateBps)
    : input.listPricePaise;
  const discountPaise = computeDiscount(input.coupon, baseTaxablePaise);

  const taxes = taxesOn(baseTaxablePaise - discountPaise, input.gstRateBps, input.taxMode);
  const gstPaise = taxes.cgstPaise + taxes.sgstPaise + taxes.igstPaise;

  // Inclusive price, no discount: the customer pays exactly the advertised price and the
  // taxable value absorbs the rounding.
  const exactInclusive = input.priceIncludesGst && discountPaise === 0;
  const taxablePaise = exactInclusive
    ? input.listPricePaise - gstPaise
    : baseTaxablePaise - discountPaise;

  return {
    listPricePaise: input.listPricePaise,
    priceIncludesGst: input.priceIncludesGst,
    gstRateBps: input.gstRateBps,
    taxMode: input.taxMode,
    baseTaxablePaise: exactInclusive ? taxablePaise : baseTaxablePaise,
    discountPaise,
    taxablePaise,
    ...taxes,
    gstPaise,
    totalPaise: taxablePaise + gstPaise,
  };
}

/** CGST + SGST when the buyer is in the supplier's state, otherwise IGST. */
export function taxModeFor(supplierStateCode: string, buyerStateCode: string): TaxMode {
  return supplierStateCode === buyerStateCode ? 'INTRA_STATE' : 'INTER_STATE';
}

// ---------------------------------------------------------------------------
// Coupon eligibility
// ---------------------------------------------------------------------------

export interface CouponRecord extends CouponTerms {
  active: boolean;
  validFrom: Date | null;
  validUntil: Date | null;
  minOrderPaise: number | null;
  usageLimit: number | null;
  perUserLimit: number;
  firstPurchaseOnly: boolean;
  appliesToAllCourses: boolean;
  courseIds: readonly string[];
}

export interface CouponContext {
  now: Date;
  courseId: string;
  listPricePaise: number;
  /** Redemptions by everyone so far. */
  redemptionCount: number;
  /** Known only when a student is signed in (checkout); omitted on the public pricing page. */
  userRedemptionCount?: number;
  isFirstPurchase?: boolean;
}

export type CouponRejection =
  | 'inactive'
  | 'not_started'
  | 'expired'
  | 'not_for_course'
  | 'min_order'
  | 'usage_limit'
  | 'per_user_limit'
  | 'first_purchase_only';

export type CouponCheck = { ok: true } | { ok: false; reason: CouponRejection; message: string };

export function formatInr(paise: number, options: { showPaise?: boolean } = {}): string {
  const showPaise = options.showPaise ?? paise % 100 !== 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: showPaise ? 2 : 0,
    maximumFractionDigits: showPaise ? 2 : 0,
  }).format(paise / 100);
}

export function checkCoupon(coupon: CouponRecord, ctx: CouponContext): CouponCheck {
  const fail = (reason: CouponRejection, message: string): CouponCheck => ({
    ok: false,
    reason,
    message,
  });
  if (!coupon.active) return fail('inactive', 'This coupon code is not valid.');
  if (coupon.validFrom && ctx.now < coupon.validFrom)
    return fail('not_started', 'This coupon is not active yet.');
  if (coupon.validUntil && ctx.now > coupon.validUntil)
    return fail('expired', 'This coupon has expired.');
  if (!coupon.appliesToAllCourses && !coupon.courseIds.includes(ctx.courseId)) {
    return fail('not_for_course', 'This coupon does not apply to this course.');
  }
  if (coupon.minOrderPaise !== null && ctx.listPricePaise < coupon.minOrderPaise) {
    return fail(
      'min_order',
      `This coupon needs an order of at least ${formatInr(coupon.minOrderPaise)}.`,
    );
  }
  if (coupon.usageLimit !== null && ctx.redemptionCount >= coupon.usageLimit) {
    return fail('usage_limit', 'This coupon has been fully used.');
  }
  if (ctx.userRedemptionCount !== undefined && ctx.userRedemptionCount >= coupon.perUserLimit) {
    return fail('per_user_limit', 'You have already used this coupon.');
  }
  if (coupon.firstPurchaseOnly && ctx.isFirstPurchase === false) {
    return fail('first_purchase_only', 'This coupon is for a first purchase only.');
  }
  return { ok: true };
}
