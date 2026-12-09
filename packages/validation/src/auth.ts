import { z } from 'zod';
import {
  emailSchema,
  gstStateCodeSchema,
  indianMobileSchema,
  passwordSchema,
  personNameSchema,
  professionSchema,
  referralCodeSchema,
} from './common.js';

/** Optional field that arrives as "" from an empty input. */
const optionalReferral = z
  .string()
  .trim()
  .transform((v) => (v === '' ? undefined : v))
  .pipe(referralCodeSchema.optional())
  .optional();

const turnstileToken = z.string().max(4096).optional();

// ---------------------------------------------------------------------------
// Students (SPEC §2.1)
// ---------------------------------------------------------------------------

export const registerSchema = z
  .object({
    fullName: personNameSchema,
    email: emailSchema,
    mobile: indianMobileSchema,
    password: passwordSchema,
    stateCode: gstStateCodeSchema,
    profession: professionSchema,
    referralCode: optionalReferral,
    acceptTerms: z.literal(true, {
      message: 'You must accept the Terms of Use and Privacy Policy to register.',
    }),
    marketingOptIn: z.boolean().optional().default(false),
    turnstileToken,
  })
  .refine((v) => v.password.toLowerCase() !== v.email, {
    path: ['password'],
    message: 'Your password must not be your email address.',
  });

export type RegisterInput = z.input<typeof registerSchema>;
export type RegisterData = z.output<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password.').max(256),
  rememberMe: z.boolean().optional().default(false),
});

export type LoginInput = z.input<typeof loginSchema>;

export const forgotPasswordSchema = z.object({
  email: emailSchema,
  turnstileToken,
});

export type ForgotPasswordInput = z.input<typeof forgotPasswordSchema>;

/** Tokens are 32 random bytes, base64url (43 characters). */
export const opaqueTokenSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{43}$/, 'This link is not valid.');

export const resetPasswordSchema = z.object({
  token: opaqueTokenSchema,
  password: passwordSchema,
});

export type ResetPasswordInput = z.input<typeof resetPasswordSchema>;

/** Front-end form: adds a confirmation field. */
export const resetPasswordFormSchema = z
  .object({ password: passwordSchema, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'The two passwords do not match.',
  });

export const verifyEmailSchema = z.object({ token: opaqueTokenSchema });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password.').max(256),
    newPassword: passwordSchema,
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    path: ['newPassword'],
    message: 'Choose a password different from your current one.',
  });

// ---------------------------------------------------------------------------
// Staff (SPEC §3: mandatory TOTP)
// ---------------------------------------------------------------------------

export const adminLoginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password.').max(256),
});

export const totpCodeSchema = z
  .string()
  .transform((v) => v.replace(/\s/g, ''))
  .pipe(z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.'));

/** Recovery codes are shown as xxxxx-xxxxx (lower-case base32). */
export const recoveryCodeSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((v) => v.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^[a-z2-7]{10}$/, 'Enter a recovery code, e.g. abcde-23456.'));

export const adminTotpVerifySchema = z.union([
  z.object({ code: totpCodeSchema }),
  z.object({ recoveryCode: recoveryCodeSchema }),
]);

export const adminTotpEnrolSchema = z.object({ code: totpCodeSchema });

// ---------------------------------------------------------------------------
// API error shape (all non-2xx JSON responses)
// ---------------------------------------------------------------------------

export interface ApiErrorBody {
  statusCode: number;
  /** Stable machine-readable code, e.g. "invalid_credentials". */
  code: string;
  /** Plain-English message safe to show to the user. */
  message: string;
  /** Per-field messages for form validation errors. */
  fieldErrors?: Record<string, string>;
  /** Seconds until a rate-limited action may be retried. */
  retryAfterSeconds?: number;
}

/** Next step after the admin password: a code, two-factor setup, or none (two-factor switched off). */
export type AdminLoginNext = 'totp' | 'enrol' | 'none';
