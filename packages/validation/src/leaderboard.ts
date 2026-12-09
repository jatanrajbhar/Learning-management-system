/**
 * Leaderboard (SPEC §2.7, plan decision D6), certificates (§2.10) and referral rewards (§2.11):
 * pure rules shared by the API and the tests.
 */
import { z } from 'zod';
import { rupeesToPaise } from './admin.js';
import { personNameSchema } from './common.js';
import { QUIZ } from './constants.js';

// ---------------------------------------------------------------------------
// Leaderboard
// ---------------------------------------------------------------------------

export interface FirstAttempt {
  /** Correct answers on the student's FIRST attempt at a sub-chapter's test (0–3). */
  correct: number;
  completedAt: Date;
}

export interface LeaderboardEntry {
  userId: string;
  points: number;
  /** First attempts taken. */
  attempts: number;
  /** Sub-chapters completed. */
  completed: number;
  /** When the current points total was reached. */
  reachedAt: Date;
}

export interface RankedEntry extends LeaderboardEntry {
  rank: number;
  /** points ÷ (3 × first attempts), 0–1. */
  accuracy: number;
}

/**
 * One student's standing. Students with no first attempts do not appear (D6). The total was
 * reached at the last first attempt that added points (or the first attempt, for a total of 0).
 */
export function leaderboardEntry(
  userId: string,
  firstAttempts: readonly FirstAttempt[],
  completed: number,
): LeaderboardEntry | null {
  if (!firstAttempts.length) return null;
  const points = firstAttempts.reduce((s, a) => s + a.correct, 0);
  const scoring = firstAttempts.filter((a) => a.correct > 0).map((a) => a.completedAt.getTime());
  const all = firstAttempts.map((a) => a.completedAt.getTime());
  const reachedAt = new Date(scoring.length ? Math.max(...scoring) : Math.min(...all));
  return { userId, points, attempts: firstAttempts.length, completed, reachedAt };
}

/**
 * SPEC §2.7 order: 1) points, 2) accuracy, 3) sub-chapters completed — higher first —
 * 4) earlier time the current total was reached. Accuracy is compared exactly (cross-multiplied).
 */
export function compareEntries(a: LeaderboardEntry, b: LeaderboardEntry): number {
  if (a.points !== b.points) return b.points - a.points;
  const accuracy = b.points * a.attempts - a.points * b.attempts;
  if (accuracy !== 0) return accuracy;
  if (a.completed !== b.completed) return b.completed - a.completed;
  return a.reachedAt.getTime() - b.reachedAt.getTime();
}

/** Sorted with ranks. Students equal on all four criteria share a rank (1, 2, 2, 4). */
export function rankLeaderboard(entries: readonly LeaderboardEntry[]): RankedEntry[] {
  const sorted = [...entries].sort(
    (a, b) => compareEntries(a, b) || a.userId.localeCompare(b.userId),
  );
  const ranked: RankedEntry[] = [];
  sorted.forEach((e, i) => {
    const previous = ranked[i - 1];
    const rank = previous && compareEntries(previous, e) === 0 ? previous.rank : i + 1;
    ranked.push({
      ...e,
      rank,
      accuracy: e.attempts ? e.points / (QUIZ.QUESTIONS_PER_ATTEMPT * e.attempts) : 0,
    });
  });
  return ranked;
}

const IST_MS = 19_800_000;

/** Calendar month in Indian time, e.g. "2026-11". */
export function istMonth(at: Date): string {
  return new Date(at.getTime() + IST_MS).toISOString().slice(0, 7);
}

/** [start, end) of an IST calendar month, as instants. */
export function istMonthRange(month: string): { start: Date; end: Date } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const start = new Date(Date.UTC(y, m - 1, 1) - IST_MS);
  const end = new Date(Date.UTC(m === 12 ? y + 1 : y, m === 12 ? 0 : m, 1) - IST_MS);
  return { start, end };
}

export const leaderboardQuerySchema = z.object({
  course: z.string().trim().min(1).max(120),
  period: z.enum(['all', 'month']).default('all'),
});

export const nicknameSchema = z.object({
  nickname: z
    .string()
    .trim()
    .max(30, 'At most 30 characters.')
    .refine(
      (v) => v === '' || /^[\p{L}\p{N} ._-]{3,30}$/u.test(v),
      'Use 3–30 letters, digits, spaces, dots or dashes.',
    )
    .transform((v) => (v === '' ? null : v)),
});

// ---------------------------------------------------------------------------
// Certificates
// ---------------------------------------------------------------------------

/** "CFA-2026-000123" (SPEC §2.10), consecutive per calendar year. */
export function certificateNumber(year: number, sequence: number): string {
  return `CFA-${year}-${String(sequence).padStart(6, '0')}`;
}

/** The student confirms (or corrects) the spelling of their name once, before the first certificate. */
export const confirmNameSchema = z.object({ fullName: personNameSchema });

export const revokeCertificateSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, 'Give the reason (it is shown on the verification page).')
    .max(300),
});

// ---------------------------------------------------------------------------
// Referral reward rules (SPEC §2.11: not decided yet, so every rule starts disabled)
// ---------------------------------------------------------------------------

export const REFERRAL_REWARD_TYPES = [
  'DISCOUNT_COUPON',
  'CASHBACK_CREDIT',
  'ACCESS_EXTENSION',
] as const;

const couponConfig = z.object({
  percentOff: z.coerce.number().int().min(1).max(100),
  validDays: z.coerce.number().int().min(1).max(365),
});
const cashbackConfig = z.object({
  amountRupees: rupeesToPaise.pipe(z.number().int().min(100, 'At least ₹1.')),
});
const extensionConfig = z.object({ extensionDays: z.coerce.number().int().min(1).max(365) });

export const referralRuleSchema = z
  .object({
    name: z.string().trim().min(3).max(120),
    rewardType: z.enum(REFERRAL_REWARD_TYPES),
    recipient: z.enum(['REFERRER', 'REFEREE', 'BOTH']),
    config: z.record(z.string(), z.unknown()),
    validFrom: z.iso.datetime({ offset: true }).nullable().optional(),
    validUntil: z.iso.datetime({ offset: true }).nullable().optional(),
  })
  .transform((v, ctx) => {
    const schema =
      v.rewardType === 'DISCOUNT_COUPON'
        ? couponConfig
        : v.rewardType === 'CASHBACK_CREDIT'
          ? cashbackConfig
          : extensionConfig;
    const parsed = schema.safeParse(v.config);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({
          code: 'custom',
          path: ['config', ...issue.path.map(String)],
          message: issue.message,
        });
      }
      return z.NEVER;
    }
    // Cashback is stored in paise.
    const config =
      v.rewardType === 'CASHBACK_CREDIT'
        ? { amountPaise: (parsed.data as { amountRupees: number }).amountRupees }
        : parsed.data;
    return { ...v, config };
  });

export type ReferralRuleInput = z.input<typeof referralRuleSchema>;

export const referralRuleEnableSchema = z.object({ enabled: z.boolean() });
