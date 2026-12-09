import { describe, expect, it } from 'vitest';
import {
  dailySeries,
  extendAccessSchema,
  istDay,
  istDayRange,
  lastIstDays,
  percent,
  rankHardest,
  reasonSchema,
  studentListQuerySchema,
} from './analytics.js';

describe('IST days', () => {
  it('puts a payment at 00:30 IST on the Indian date, not the UTC one', () => {
    expect(istDay(new Date('2026-03-01T19:00:00Z'))).toBe('2026-03-02'); // 00:30 IST on 2 March
    expect(istDay(new Date('2026-03-01T18:29:59Z'))).toBe('2026-03-01'); // 23:59:59 IST
  });

  it('gives each day as [00:00 IST, next 00:00 IST)', () => {
    const { start, end } = istDayRange('2026-03-02');
    expect(start.toISOString()).toBe('2026-03-01T18:30:00.000Z');
    expect(end.toISOString()).toBe('2026-03-02T18:30:00.000Z');
  });

  it('lists the last n days oldest first, ending today, across a month end', () => {
    expect(lastIstDays(new Date('2026-03-02T04:00:00Z'), 4)).toEqual([
      '2026-02-27',
      '2026-02-28',
      '2026-03-01',
      '2026-03-02',
    ]);
  });

  it('fills days without data with zero and ignores rows outside the range', () => {
    const days = ['2026-03-01', '2026-03-02', '2026-03-03'];
    const series = dailySeries(days, [
      { at: new Date('2026-03-01T19:00:00Z'), value: 500 }, // 2 March IST
      { at: new Date('2026-03-02T10:00:00Z'), value: 250 }, // 2 March IST
      { at: new Date('2026-02-20T10:00:00Z'), value: 999 }, // outside
    ]);
    expect(series).toEqual([
      { day: '2026-03-01', value: 0 },
      { day: '2026-03-02', value: 750 },
      { day: '2026-03-03', value: 0 },
    ]);
  });
});

describe('percent', () => {
  it('rounds to one decimal and is null without a denominator', () => {
    expect(percent(2, 3)).toBe(66.7);
    expect(percent(0, 4)).toBe(0);
    expect(percent(1, 0)).toBeNull();
  });
});

describe('hardest questions', () => {
  const q = (questionId: string, answered: number, wrong: number) => ({
    questionId,
    answered,
    wrong,
  });

  it('orders by wrong percentage, highest first', () => {
    const ranked = rankHardest([q('a', 10, 2), q('b', 10, 7), q('c', 20, 10)], 5);
    expect(ranked.map((r) => [r.questionId, r.wrongPercent])).toEqual([
      ['b', 70],
      ['c', 50],
      ['a', 20],
    ]);
  });

  it('leaves out questions answered fewer than the minimum number of times', () => {
    expect(rankHardest([q('rare', 2, 2), q('common', 8, 4)], 5).map((r) => r.questionId)).toEqual([
      'common',
    ]);
  });

  it('breaks equal percentages by more answers, then by id', () => {
    const ranked = rankHardest([q('z', 10, 5), q('y', 20, 10), q('x', 10, 5)], 1);
    expect(ranked.map((r) => r.questionId)).toEqual(['y', 'x', 'z']);
  });
});

describe('admin requests', () => {
  it('reads an access end date as the end of that day in India', () => {
    const { validUntil } = extendAccessSchema.parse({ validUntil: '2027-03-31' });
    expect(validUntil.toISOString()).toBe('2027-03-31T18:29:59.000Z');
    expect(extendAccessSchema.safeParse({ validUntil: '31/03/2027' }).success).toBe(false);
  });

  it('defaults the student filters and rejects unknown values', () => {
    expect(studentListQuerySchema.parse({})).toEqual({ status: 'any', access: 'any', page: 1 });
    expect(studentListQuerySchema.safeParse({ access: 'lapsed' }).success).toBe(false);
  });

  it('needs a real reason for blocking or revoking', () => {
    expect(reasonSchema.safeParse({ reason: 'no' }).success).toBe(false);
    expect(reasonSchema.parse({ reason: '  Shared login with colleagues.  ' }).reason).toBe(
      'Shared login with colleagues.',
    );
  });
});
