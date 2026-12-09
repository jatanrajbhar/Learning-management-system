import { describe, expect, it } from 'vitest';
import {
  couponCodeSchema,
  emailSchema,
  gstinSchema,
  indianMobileSchema,
  personNameSchema,
  referralCodeSchema,
} from './common.js';
import { gstinCheckCharacter, isValidGstin } from './india.js';

describe('emailSchema', () => {
  it('trims and lower-cases', () => {
    expect(emailSchema.parse('  Partner@Firm.IN ')).toBe('partner@firm.in');
  });
  it('rejects malformed addresses', () => {
    expect(emailSchema.safeParse('partner@').success).toBe(false);
  });
});

describe('indianMobileSchema', () => {
  it.each(['9876543210', '98765 43210', '+91 98765-43210', '919876543210', '09876543210'])(
    'normalises %s to E.164',
    (input) => {
      expect(indianMobileSchema.parse(input)).toBe('+919876543210');
    },
  );
  it.each(['5876543210', '98765', '+1 4155550100'])('rejects %s', (input) => {
    expect(indianMobileSchema.safeParse(input).success).toBe(false);
  });
});

describe('GSTIN', () => {
  it('computes the mod-36 check character', () => {
    // Widely published sample GSTIN.
    expect(gstinCheckCharacter('27AAPFU0939F1Z')).toBe('V');
    expect(isValidGstin('27AAPFU0939F1ZV')).toBe(true);
  });
  it('rejects a wrong check character', () => {
    expect(isValidGstin('27AAPFU0939F1ZA')).toBe(false);
  });
  it('rejects an unknown state code', () => {
    const body = '99AAPFU0939F1Z';
    expect(isValidGstin(body + gstinCheckCharacter(body))).toBe(false);
  });
  it('upper-cases input', () => {
    expect(gstinSchema.parse(' 27aapfu0939f1zv ')).toBe('27AAPFU0939F1ZV');
  });
});

describe('codes and names', () => {
  it('accepts referral codes without ambiguous glyphs', () => {
    expect(referralCodeSchema.parse('k7m2q9xa')).toBe('K7M2Q9XA');
    expect(referralCodeSchema.safeParse('K7M2Q9X0').success).toBe(false); // contains 0
  });
  it('normalises coupon codes', () => {
    expect(couponCodeSchema.parse(' launch-20 ')).toBe('LAUNCH-20');
  });
  it('accepts names with initials and apostrophes', () => {
    expect(personNameSchema.parse("R. K. D'Souza")).toBe("R. K. D'Souza");
    expect(personNameSchema.safeParse('1234').success).toBe(false);
  });
});
