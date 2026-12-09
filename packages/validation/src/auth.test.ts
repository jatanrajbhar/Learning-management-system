import { describe, expect, it } from 'vitest';
import {
  adminTotpVerifySchema,
  loginSchema,
  recoveryCodeSchema,
  registerSchema,
  resetPasswordFormSchema,
  totpCodeSchema,
} from './auth.js';

const valid = {
  fullName: 'Aditi Rao',
  email: 'Aditi.Rao@Example.com',
  mobile: '98200 00001',
  password: 'Closures-And-Scope-2026!',
  stateCode: '27',
  profession: 'SOFTWARE_DEVELOPER',
  acceptTerms: true,
};

describe('registerSchema', () => {
  it('normalises email, mobile and an empty referral code', () => {
    const data = registerSchema.parse({ ...valid, referralCode: '' });
    expect(data.email).toBe('aditi.rao@example.com');
    expect(data.mobile).toBe('+919820000001');
    expect(data.referralCode).toBeUndefined();
    expect(data.marketingOptIn).toBe(false);
  });

  it('requires consent to the Terms and Privacy Policy', () => {
    const result = registerSchema.safeParse({ ...valid, acceptTerms: false });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['acceptTerms']);
  });

  it('refuses a password equal to the email address', () => {
    const result = registerSchema.safeParse({
      ...valid,
      email: 'longpassword@x.in',
      password: 'LongPassword@x.in',
    });
    expect(result.error?.issues.map((i) => i.path[0])).toContain('password');
  });

  it('requires at least 10 characters in a password', () => {
    expect(registerSchema.safeParse({ ...valid, password: 'Short-1!' }).success).toBe(false);
  });
});

describe('loginSchema', () => {
  it('defaults "remember me" to off', () => {
    expect(loginSchema.parse({ email: 'a@b.in', password: 'x' }).rememberMe).toBe(false);
  });
});

describe('reset form', () => {
  it('requires matching passwords', () => {
    const result = resetPasswordFormSchema.safeParse({
      password: 'Long-enough-1',
      confirmPassword: 'different-1',
    });
    expect(result.error?.issues[0]?.path).toEqual(['confirmPassword']);
  });
});

describe('two-factor inputs', () => {
  it('accepts a 6-digit code with spaces', () => {
    expect(totpCodeSchema.parse('123 456')).toBe('123456');
    expect(totpCodeSchema.safeParse('12345').success).toBe(false);
  });
  it('normalises recovery codes', () => {
    expect(recoveryCodeSchema.parse(' ABCDE-23456 ')).toBe('abcde23456');
  });
  it('accepts either a code or a recovery code', () => {
    expect(adminTotpVerifySchema.parse({ code: '123456' })).toEqual({ code: '123456' });
    expect(adminTotpVerifySchema.parse({ recoveryCode: 'abcde-23456' })).toEqual({
      recoveryCode: 'abcde23456',
    });
  });
});
