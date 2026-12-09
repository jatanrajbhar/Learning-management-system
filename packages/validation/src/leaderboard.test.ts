import { describe, expect, it } from 'vitest';
import {
  certificateNumber,
  compareEntries,
  istMonth,
  istMonthRange,
  leaderboardEntry,
  nicknameSchema,
  rankLeaderboard,
  referralRuleSchema,
  type LeaderboardEntry,
} from './leaderboard.js';

const at = (minutes: number) => new Date(Date.UTC(2026, 10, 1, 4, 30) + minutes * 60_000);
const entry = (
  userId: string,
  points: number,
  attempts: number,
  completed: number,
  reachedAt: number,
): LeaderboardEntry => ({
  userId,
  points,
  attempts,
  completed,
  reachedAt: at(reachedAt),
});

describe('a student’s standing', () => {
  it('counts first attempts only and finds when the current total was reached', () => {
    const e = leaderboardEntry(
      'a',
      [
        { correct: 3, completedAt: at(10) },
        { correct: 2, completedAt: at(50) },
        { correct: 0, completedAt: at(90) }, // adds nothing: the total was reached at 50
      ],
      3,
    )!;
    expect(e).toMatchObject({ points: 5, attempts: 3, completed: 3 });
    expect(e.reachedAt).toEqual(at(50));
  });

  it('a total of 0 is reached at the first attempt; no attempts means no entry (D6)', () => {
    expect(
      leaderboardEntry(
        'a',
        [
          { correct: 0, completedAt: at(30) },
          { correct: 0, completedAt: at(5) },
        ],
        0,
      )!.reachedAt,
    ).toEqual(at(5));
    expect(leaderboardEntry('a', [], 2)).toBeNull();
  });
});

describe('ranking and every tie-break (SPEC §2.7)', () => {
  it('1 — more points first', () => {
    expect(compareEntries(entry('a', 10, 5, 5, 0), entry('b', 9, 3, 9, -100))).toBeLessThan(0);
  });

  it('2 — equal points: higher accuracy first', () => {
    // 12 of 12 possible (100%) beats 12 of 15 (80%).
    expect(
      rankLeaderboard([entry('imran', 12, 5, 5, 0), entry('priya', 12, 4, 4, 100)]).map(
        (e) => e.userId,
      ),
    ).toEqual(['priya', 'imran']);
  });

  it('3 — equal points and accuracy: more sub-chapters completed first', () => {
    expect(
      rankLeaderboard([entry('arjun', 3, 2, 1, 0), entry('meera', 3, 2, 2, 50)]).map(
        (e) => e.userId,
      ),
    ).toEqual(['meera', 'arjun']);
  });

  it('4 — equal on all three: whoever reached the total earlier comes first', () => {
    expect(
      rankLeaderboard([entry('rahul', 14, 6, 6, 200), entry('sneha', 14, 6, 6, 100)]).map(
        (e) => e.userId,
      ),
    ).toEqual(['sneha', 'rahul']);
  });

  it('students equal on all four criteria share a rank, and the next rank skips', () => {
    const ranked = rankLeaderboard([
      entry('c', 9, 3, 3, 10),
      entry('a', 12, 4, 4, 0),
      entry('b', 9, 3, 3, 10),
      entry('d', 3, 1, 1, 0),
    ]);
    expect(ranked.map((e) => [e.userId, e.rank])).toEqual([
      ['a', 1],
      ['b', 2],
      ['c', 2],
      ['d', 4],
    ]);
  });

  it('reproduces the seeded order (packages/db/prisma/seed.ts)', () => {
    const seeded = [
      entry('Rahul', 14, 6, 6, 300),
      entry('Kavya', 6, 2, 2, 0),
      entry('Aditi', 17, 6, 6, 0),
      entry('Arjun', 3, 2, 1, 0),
      entry('Sneha', 14, 6, 6, 200),
      entry('Imran', 12, 5, 5, 0),
      entry('Farah', 5, 2, 2, 0),
      entry('Vikram', 6, 3, 2, 0),
      entry('Priya', 12, 4, 4, 0),
      entry('Meera', 3, 2, 2, 0),
    ];
    expect(rankLeaderboard(seeded).map((e) => e.userId)).toEqual([
      'Aditi',
      'Sneha',
      'Rahul',
      'Priya',
      'Imran',
      'Kavya',
      'Vikram',
      'Farah',
      'Meera',
      'Arjun',
    ]);
  });

  it('reports accuracy as points ÷ (3 × first attempts)', () => {
    expect(rankLeaderboard([entry('a', 12, 5, 5, 0)])[0]!.accuracy).toBeCloseTo(0.8);
  });
});

describe('monthly view in Indian time (D6)', () => {
  it('uses the IST calendar month', () => {
    expect(istMonth(new Date('2026-11-30T18:29:59Z'))).toBe('2026-11');
    expect(istMonth(new Date('2026-11-30T18:30:00Z'))).toBe('2026-12');
  });

  it('gives the month as instants', () => {
    expect(istMonthRange('2026-12')).toEqual({
      start: new Date('2026-11-30T18:30:00Z'),
      end: new Date('2026-12-31T18:30:00Z'),
    });
  });
});

describe('certificates and profile', () => {
  it('numbers certificates CFA-YYYY-000001', () => {
    expect(certificateNumber(2026, 1)).toBe('CFA-2026-000001');
  });

  it('accepts a short nickname or none', () => {
    expect(nicknameSchema.parse({ nickname: '  ReactDev ' })).toEqual({ nickname: 'ReactDev' });
    expect(nicknameSchema.parse({ nickname: '' })).toEqual({ nickname: null });
    expect(nicknameSchema.safeParse({ nickname: '<b>' }).success).toBe(false);
  });
});

describe('referral reward rules', () => {
  it('validates the settings for each reward type', () => {
    expect(
      referralRuleSchema.parse({
        name: 'Ten percent off',
        rewardType: 'DISCOUNT_COUPON',
        recipient: 'REFEREE',
        config: { percentOff: '10', validDays: 30 },
      }).config,
    ).toEqual({ percentOff: 10, validDays: 30 });
    expect(
      referralRuleSchema.parse({
        name: 'Cashback',
        rewardType: 'CASHBACK_CREDIT',
        recipient: 'REFERRER',
        config: { amountRupees: '500' },
      }).config,
    ).toEqual({ amountPaise: 50_000 });
    const bad = referralRuleSchema.safeParse({
      name: 'Extension',
      rewardType: 'ACCESS_EXTENSION',
      recipient: 'BOTH',
      config: { extensionDays: 0 },
    });
    expect(bad.success).toBe(false);
    expect(bad.error!.issues[0]!.path).toEqual(['config', 'extensionDays']);
  });
});
