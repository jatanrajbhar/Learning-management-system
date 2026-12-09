import { z } from 'zod';
import {
  couponCodeSchema,
  emailSchema,
  indianMobileSchema,
  personNameSchema,
  professionSchema,
} from './common.js';

/** SITE "Ask a question" form (SPEC §1). */
export const enquirySchema = z.object({
  name: personNameSchema,
  email: emailSchema,
  /** Optional; normalised to E.164 when given. */
  phone: z
    .string()
    .trim()
    .transform((v) => (v === '' ? undefined : v))
    .pipe(indianMobileSchema.optional())
    .optional(),
  profession: z
    .union([professionSchema, z.literal('')])
    .transform((v) => (v === '' ? undefined : v))
    .optional(),
  subject: z
    .string()
    .trim()
    .min(3, 'Enter a short subject.')
    .max(150, 'Keep the subject under 150 characters.'),
  message: z
    .string()
    .trim()
    .min(20, 'Please give a little more detail (at least 20 characters).')
    .max(4000, 'Keep the message under 4,000 characters.'),
  consent: z.literal(true, {
    message: 'Please agree so that we can use your details to reply.',
  }),
  turnstileToken: z.string().max(4096).optional(),
  /** Page the form was sent from, for the admin inbox. */
  sourcePage: z.string().max(200).optional(),
});

export type EnquiryInput = z.input<typeof enquirySchema>;
export type EnquiryData = z.output<typeof enquirySchema>;

export const couponValidateSchema = z.object({
  code: couponCodeSchema,
  courseSlug: z.string().trim().min(1).max(120),
});

/**
 * Certificate lookup: either the certificate number printed on the PDF (CFA-2026-000001) or the
 * verification id in the QR code link.
 */
export const certificateLookupSchema = z
  .string()
  .trim()
  .max(64)
  .transform((v) => (/^cfa-\d{4}-\d{6}$/i.test(v) ? v.toUpperCase() : v))
  .pipe(
    z
      .string()
      .regex(
        /^(CFA-\d{4}-\d{6}|[A-Za-z0-9_-]{16})$/,
        'Enter the certificate number, for example CFA-2026-000123.',
      ),
  );
