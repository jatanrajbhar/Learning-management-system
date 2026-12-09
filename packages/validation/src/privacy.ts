import { z } from 'zod';

/** DPDP data requests (SPEC §4): a copy of my data, or delete my account. */
export const dataRequestSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('EXPORT') }),
  z.object({
    type: z.literal('DELETE'),
    password: z.string().min(1, 'Enter your password.').max(200),
    // Typed by the student, so the request is never sent by accident.
    confirm: z
      .string()
      .refine((v) => v.trim().toUpperCase() === 'DELETE', 'Type DELETE to confirm.'),
  }),
]);
export type DataRequestInput = z.input<typeof dataRequestSchema>;

export const dataRequestRejectSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(10, 'Explain the reason in at least 10 characters; the student receives it.')
    .max(1000),
});

export const dataRequestListSchema = z.object({
  status: z
    .enum(['open', 'PENDING', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'all'])
    .default('open'),
});
