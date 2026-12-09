import { z } from 'zod';
import { AUTH } from './constants.js';
import { GST_STATE_CODES, isValidGstin } from './india.js';

/** Emails are trimmed and lower-cased before storage and lookup. */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ message: 'Enter a valid email address.' }).max(254));

export const passwordSchema = z
  .string()
  .min(AUTH.PASSWORD_MIN_LENGTH, `Use at least ${AUTH.PASSWORD_MIN_LENGTH} characters.`)
  .max(AUTH.PASSWORD_MAX_LENGTH, `Use at most ${AUTH.PASSWORD_MAX_LENGTH} characters.`);

/**
 * Indian mobile number. Accepts "98765 43210", "+91 98765-43210", "09876543210";
 * normalises to E.164 (+919876543210).
 */
export const indianMobileSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ''))
  .transform((v) => v.replace(/^(\+91|91|0)(?=\d{10}$)/, ''))
  .pipe(z.string().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit Indian mobile number.'))
  .transform((v) => `+91${v}`);

export const gstStateCodeSchema = z.enum(GST_STATE_CODES, {
  message: 'Select your state or union territory.',
});

export const gstinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine(isValidGstin, 'Enter a valid 15-character GSTIN.');

export const PROFESSIONS = [
  'SOFTWARE_DEVELOPER',
  'CAREER_SWITCHER',
  'CS_STUDENT',
  'BOOTCAMP_GRADUATE',
  'DESIGNER',
  'FREELANCER',
  'IT_PROFESSIONAL',
  'STUDENT',
  'OTHER',
] as const;

export const PROFESSION_LABELS: Record<(typeof PROFESSIONS)[number], string> = {
  SOFTWARE_DEVELOPER: 'Working developer',
  CAREER_SWITCHER: 'Career switcher',
  CS_STUDENT: 'Computer science student',
  BOOTCAMP_GRADUATE: 'Bootcamp graduate',
  DESIGNER: 'Designer moving into code',
  FREELANCER: 'Freelancer',
  IT_PROFESSIONAL: 'IT, QA or support professional',
  STUDENT: 'Student',
  OTHER: 'Other',
};

export const professionSchema = z.enum(PROFESSIONS, { message: 'Select your profession.' });

/** Amounts are always integer paise. */
export const paiseSchema = z.number().int().nonnegative();

/** Person's name as it should appear on a certificate. */
export const personNameSchema = z
  .string()
  .trim()
  .min(2, 'Enter your full name.')
  .max(120)
  .regex(
    /^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u,
    'Use letters, spaces, full stops, apostrophes or hyphens.',
  )
  // The name is printed on certificates exactly as stored: one space between words.
  .transform((v) => v.replace(/\s+/g, ' '));

/** Referral codes: 8 uppercase characters without ambiguous glyphs (0/O, 1/I/L). */
export const REFERRAL_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const referralCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(new RegExp(`^[${REFERRAL_CODE_ALPHABET}]{8}$`), 'Enter a valid referral code.');

export const couponCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{2,31}$/, 'Coupon codes are 3–32 letters, digits or hyphens.');
