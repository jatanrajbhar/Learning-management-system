import { describe, expect, it } from 'vitest';
import {
  attendanceStats,
  buildIcs,
  displayName,
  maskBlockedWords,
  DEFAULT_BLOCKED_WORDS,
} from './live.js';

const t = (minutes: number) => new Date(Date.UTC(2026, 11, 3, 13, 30) + minutes * 60_000);

describe('attendance analytics', () => {
  const start = t(0);
  const end = t(60);

  it('counts unique viewers, peak concurrent and average minutes', () => {
    const s = attendanceStats(
      [
        { userId: 'a', joinedAt: t(0), leftAt: t(60) },
        { userId: 'b', joinedAt: t(10), leftAt: t(40) },
        { userId: 'c', joinedAt: t(30), leftAt: t(50) },
      ],
      start,
      end,
    );
    expect(s.uniqueViewers).toBe(3);
    expect(s.peakConcurrent).toBe(3); // 30–40
    expect(s.secondsByUser.get('a')).toBe(3600);
    expect(s.secondsByUser.get('b')).toBe(1800);
    expect(s.averageMinutes).toBe(36.7); // (60 + 30 + 20) / 3
  });

  it('counts a student with two tabs once, and overlapping time once', () => {
    const s = attendanceStats(
      [
        { userId: 'a', joinedAt: t(0), leftAt: t(30) },
        { userId: 'a', joinedAt: t(20), leftAt: t(45) },
        { userId: 'a', joinedAt: t(50), leftAt: t(55) },
      ],
      start,
      end,
    );
    expect(s.uniqueViewers).toBe(1);
    expect(s.peakConcurrent).toBe(1);
    expect(s.secondsByUser.get('a')).toBe(50 * 60);
  });

  it('clips to the class and counts open connections up to the end', () => {
    const s = attendanceStats(
      [
        { userId: 'a', joinedAt: t(-15), leftAt: t(10) },
        { userId: 'b', joinedAt: t(55), leftAt: null },
        { userId: 'c', joinedAt: t(70), leftAt: t(80) },
      ],
      start,
      end,
    );
    expect(s.secondsByUser.get('a')).toBe(600);
    expect(s.secondsByUser.get('b')).toBe(300);
    expect(s.uniqueViewers).toBe(2);
  });

  it('a leave and a join at the same moment do not count as two at once', () => {
    const s = attendanceStats(
      [
        { userId: 'a', joinedAt: t(0), leftAt: t(20) },
        { userId: 'b', joinedAt: t(20), leftAt: t(40) },
      ],
      start,
      end,
    );
    expect(s.peakConcurrent).toBe(1);
  });

  it('is empty when nobody joined', () => {
    expect(attendanceStats([], start, end)).toMatchObject({
      uniqueViewers: 0,
      peakConcurrent: 0,
      averageMinutes: 0,
    });
  });
});

describe('calendar file', () => {
  const ics = buildIcs({
    uid: 'class-1',
    title: 'Classification; GRI 1, 3(b) and 6',
    description: 'Worked cases\nwith advance rulings',
    start: t(0),
    durationMin: 75,
    url: 'https://learn.webwrightacademy.com/live/class-1',
    stamp: t(-1000),
  });

  it('is a valid single-event calendar with CRLF line endings', () => {
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('DTSTART:20261203T133000Z');
    expect(ics).toContain('DTEND:20261203T144500Z');
    expect(ics).toContain('UID:class-1@webwrightacademy.com');
    expect(ics).toContain('TRIGGER:-PT15M');
    expect(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
  });

  it('escapes commas, semicolons and line breaks', () => {
    const unfolded = ics.replace(/\r\n /g, '');
    expect(unfolded).toContain('SUMMARY:Live class: Classification\\; GRI 1\\, 3(b) and 6');
    expect(unfolded).toContain(
      'DESCRIPTION:Worked cases\\nwith advance rulings\\n\\nJoin: https://learn',
    );
  });

  it('marks a cancelled class', () => {
    const cancelled = buildIcs({
      uid: 'x',
      title: 'T',
      description: null,
      start: t(0),
      durationMin: 60,
      url: 'u',
      cancelled: true,
    });
    expect(cancelled).toContain('STATUS:CANCELLED');
    expect(cancelled).toContain('METHOD:CANCEL');
  });
});

describe('chat', () => {
  it('shows "First L." unless the student chose a nickname', () => {
    expect(displayName('Aditi Rao')).toBe('Aditi R.');
    expect(displayName('Aditi Ramesh rao')).toBe('Aditi R.');
    expect(displayName('Madhu')).toBe('Madhu');
    expect(displayName('Aditi Rao', 'ReactDev')).toBe('ReactDev');
  });

  it('masks blocked words as whole words in any case, and leaves other words alone', () => {
    const words = [...DEFAULT_BLOCKED_WORDS];
    expect(maskBlockedWords('This is SHIT, frankly.', words)).toEqual({
      body: 'This is S•••, frankly.',
      masked: true,
    });
    expect(maskBlockedWords('Kamina! no', words).body).toBe('K•••••! no');
    // "Scunthorpe" and "dickens" contain blocked strings but are not blocked words.
    expect(maskBlockedWords('Scunthorpe and Dickens', words)).toEqual({
      body: 'Scunthorpe and Dickens',
      masked: false,
    });
    expect(maskBlockedWords('Section 12 applies', [])).toEqual({
      body: 'Section 12 applies',
      masked: false,
    });
  });
});
