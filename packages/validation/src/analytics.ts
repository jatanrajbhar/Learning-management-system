import { z } from 'zod';
import { uuidSchema } from './admin.js';
import { personNameSchema } from './common.js';

/**
 * ADMIN analytics and the student profile (SPEC §3). Dates are Indian calendar days: a payment at
 * 00:30 IST on 2 March belongs to 2 March even though it is 1 March in UTC.
 */

const IST_MS = 19_800_000;
const DAY_MS = 86_400_000;

/** "2026-03-02" for the IST calendar day containing `at`. */
export function istDay(at: Date): string {
  return new Date(at.getTime() + IST_MS).toISOString().slice(0, 10);
}

/** [start, end) of an IST calendar day, as instants. */
export function istDayRange(day: string): { start: Date; end: Date } {
  const start = new Date(Date.parse(`${day}T00:00:00Z`) - IST_MS);
  return { start, end: new Date(start.getTime() + DAY_MS) };
}

/** The last `n` IST days ending with today, oldest first. */
export function lastIstDays(now: Date, n: number): string[] {
  const today = istDayRange(istDay(now)).start.getTime();
  return Array.from({ length: n }, (_, i) => istDay(new Date(today - (n - 1 - i) * DAY_MS)));
}

/** Sums values per IST day over `days`, with zero for days that have none. */
export function dailySeries(
  days: readonly string[],
  rows: readonly { at: Date; value: number }[],
): { day: string; value: number }[] {
  const totals = new Map(days.map((d) => [d, 0]));
  for (const r of rows) {
    const d = istDay(r.at);
    if (totals.has(d)) totals.set(d, totals.get(d)! + r.value);
  }
  return days.map((day) => ({ day, value: totals.get(day)! }));
}

/** A percentage with one decimal, or null when there is nothing to divide by. */
export function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}

export interface QuestionStat {
  questionId: string;
  answered: number;
  wrong: number;
}

/**
 * Hardest questions (SPEC §3 "highest wrong %"). Questions answered fewer than `minAnswers`
 * times are left out, so one unlucky answer does not top the list. Ties go to the question
 * answered more often (more evidence), then by id for a stable order.
 */
export function rankHardest<T extends QuestionStat>(
  stats: readonly T[],
  minAnswers: number,
): (T & { wrongPercent: number })[] {
  return stats
    .filter((s) => s.answered >= minAnswers && s.answered > 0)
    .map((s) => ({ ...s, wrongPercent: percent(s.wrong, s.answered)! }))
    .sort(
      (a, b) =>
        b.wrong * a.answered - a.wrong * b.answered ||
        b.answered - a.answered ||
        a.questionId.localeCompare(b.questionId),
    );
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

const page = z.coerce.number().int().min(1).max(10_000).default(1);

export const studentListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: z.enum(['any', 'ACTIVE', 'BLOCKED']).default('any'),
  access: z.enum(['any', 'active', 'expired', 'none']).default('any'),
  courseId: uuidSchema.optional(),
  page,
});
export type StudentListQuery = z.output<typeof studentListQuerySchema>;

/** A date picked in ADMIN ("2027-03-31"): access runs to the end of that day in India. */
const accessEndDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date.')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'Choose a valid date.')
  .transform((v) => new Date(istDayRange(v).end.getTime() - 1000));

export const grantAccessSchema = z.object({
  courseId: uuidSchema,
  validUntil: accessEndDate,
  note: z.string().trim().max(300).optional(),
});

export const extendAccessSchema = z.object({ validUntil: accessEndDate });

export const reasonSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, 'Give a reason of at least 5 characters.')
    .max(300, 'At most 300 characters.'),
});

export const studentNameSchema = z.object({ fullName: personNameSchema });

export const quizAnalyticsQuerySchema = z.object({
  courseId: uuidSchema.optional(),
  minAnswers: z.coerce.number().int().min(1).max(1000).default(5),
});

export const dashboardQuerySchema = z.object({
  days: z.coerce
    .number()
    .int()
    .refine((n) => [7, 30, 90].includes(n), 'Choose 7, 30 or 90 days.')
    .default(30),
});
