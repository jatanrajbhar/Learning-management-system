/**
 * Live classes and chat (SPEC §2.8, §2.9): pure rules shared by the API and the tests.
 */
import { z } from 'zod';
import { CHAT } from './constants.js';
import { uuidSchema } from './admin.js';

// ---------------------------------------------------------------------------
// Attendance analytics
// ---------------------------------------------------------------------------

export interface AttendanceInterval {
  userId: string;
  joinedAt: Date;
  /** Null while still connected (counted up to the class end). */
  leftAt: Date | null;
}

export interface AttendanceStats {
  uniqueViewers: number;
  peakConcurrent: number;
  /** Mean minutes watched per student who joined. */
  averageMinutes: number;
  /** Seconds watched per student, overlapping tabs counted once. */
  secondsByUser: Map<string, number>;
}

/**
 * Viewer statistics from join/leave intervals, clipped to the class's actual start and end.
 * A student with two tabs open is one viewer, and overlapping time is counted once.
 */
export function attendanceStats(
  intervals: readonly AttendanceInterval[],
  classStart: Date,
  classEnd: Date,
): AttendanceStats {
  const start = classStart.getTime();
  const end = classEnd.getTime();
  const byUser = new Map<string, [number, number][]>();
  for (const i of intervals) {
    const a = Math.max(start, i.joinedAt.getTime());
    const b = Math.min(end, (i.leftAt ?? classEnd).getTime());
    if (b <= a) continue;
    const list = byUser.get(i.userId) ?? [];
    list.push([a, b]);
    byUser.set(i.userId, list);
  }

  const secondsByUser = new Map<string, number>();
  const merged: [number, number][] = [];
  for (const [userId, list] of byUser) {
    list.sort((x, y) => x[0] - y[0]);
    const own: [number, number][] = [];
    for (const [a, b] of list) {
      const last = own[own.length - 1];
      if (last && a <= last[1]) last[1] = Math.max(last[1], b);
      else own.push([a, b]);
    }
    secondsByUser.set(userId, Math.round(own.reduce((s, [a, b]) => s + (b - a), 0) / 1000));
    merged.push(...own);
  }

  // Sweep: +1 at each join, −1 at each leave (leaves first at equal times).
  const events = merged.flatMap(([a, b]) => [
    [a, 1],
    [b, -1],
  ]) as [number, number][];
  events.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let current = 0;
  let peakConcurrent = 0;
  for (const [, delta] of events) {
    current += delta;
    peakConcurrent = Math.max(peakConcurrent, current);
  }

  const totals = [...secondsByUser.values()];
  const averageMinutes = totals.length
    ? Math.round((totals.reduce((s, x) => s + x, 0) / totals.length / 60) * 10) / 10
    : 0;
  return { uniqueViewers: secondsByUser.size, peakConcurrent, averageMinutes, secondsByUser };
}

// ---------------------------------------------------------------------------
// Calendar file (RFC 5545)
// ---------------------------------------------------------------------------

const icsText = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsDate = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

const octets = (s: string) => new TextEncoder().encode(s).length;

/** Lines longer than 75 octets are folded with CRLF + space. */
function fold(line: string): string {
  if (octets(line) <= 75) return line;
  const parts: string[] = [];
  let current = '';
  for (const ch of line) {
    if (octets(current + ch) > (parts.length ? 74 : 75)) {
      parts.push(current);
      current = ch;
    } else current += ch;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

/** "Add to calendar" file for a live class (SPEC §2.8). */
export function buildIcs(c: {
  uid: string;
  title: string;
  description: string | null;
  start: Date;
  durationMin: number;
  url: string;
  cancelled?: boolean;
  stamp?: Date;
}): string {
  const end = new Date(c.start.getTime() + c.durationMin * 60_000);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Webwright Academy//Live classes//EN',
    'CALSCALE:GREGORIAN',
    `METHOD:${c.cancelled ? 'CANCEL' : 'PUBLISH'}`,
    'BEGIN:VEVENT',
    `UID:${c.uid}@webwrightacademy.com`,
    `DTSTAMP:${icsDate(c.stamp ?? new Date())}`,
    `DTSTART:${icsDate(c.start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(`Live class: ${c.title}`)}`,
    `DESCRIPTION:${icsText([c.description, `Join: ${c.url}`].filter(Boolean).join('\n\n'))}`,
    `URL:${c.url}`,
    `STATUS:${c.cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT15M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsText(c.title)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------

/** Students appear as "First L." unless they chose a nickname (SPEC §2.7). */
export function displayName(fullName: string, nickname?: string | null): string {
  if (nickname?.trim()) return nickname.trim();
  const parts = fullName.trim().split(/\s+/);
  const first = parts[0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1]! : '';
  return last ? `${first} ${last[0]!.toUpperCase()}.` : first;
}

/**
 * Words masked in live chat (plan decision D12): a basic English list plus common Hindi
 * transliterations. Admins extend it in Settings ("chat.blockedWords").
 */
export const DEFAULT_BLOCKED_WORDS = [
  'fuck',
  'fucking',
  'shit',
  'bitch',
  'bastard',
  'asshole',
  'dick',
  'cunt',
  'slut',
  'whore',
  'chutiya',
  'chutiye',
  'madarchod',
  'behenchod',
  'bhenchod',
  'bhosdike',
  'gandu',
  'harami',
  'kamina',
  'randi',
  'saala',
  'saali',
] as const;

/** Masks blocked words (whole words, any case). Returns whether anything was masked. */
export function maskBlockedWords(
  body: string,
  words: readonly string[],
): { body: string; masked: boolean } {
  const list = words.map((w) => w.trim().toLowerCase()).filter(Boolean);
  if (!list.length) return { body, masked: false };
  const escaped = list.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${escaped.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  let masked = false;
  const out = body.replace(re, (m) => {
    masked = true;
    return m[0] + '•'.repeat(Math.max(1, m.length - 1));
  });
  return { body: out, masked };
}

export const chatMessageSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, 'Write a message.')
    .max(CHAT.MAX_MESSAGE_LENGTH, `Messages are at most ${CHAT.MAX_MESSAGE_LENGTH} characters.`),
});

// ---------------------------------------------------------------------------
// ADMIN: scheduling, moderation, recordings
// ---------------------------------------------------------------------------

export const liveClassInputSchema = z.object({
  courseId: uuidSchema,
  title: z.string().trim().min(5, 'Give the class a title.').max(160),
  description: z
    .string()
    .trim()
    .max(1000)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional(),
  scheduledStartAt: z.iso.datetime({ offset: true, message: 'Choose the start date and time.' }),
  scheduledDurationMin: z.coerce
    .number()
    .int()
    .min(15, 'At least 15 minutes.')
    .max(480, 'At most 8 hours.'),
  /** Defaults to the staff member scheduling the class. */
  hostAdminId: uuidSchema.optional(),
});

export type LiveClassInput = z.input<typeof liveClassInputSchema>;

export const muteSchema = z.object({
  userId: uuidSchema,
  scope: z.enum(['SESSION', 'PERMANENT']),
  reason: z.string().trim().max(200).optional(),
});
export const unmuteSchema = z.object({ userId: uuidSchema });
export const removeFromSessionSchema = z.object({
  userId: uuidSchema,
  reason: z.string().trim().max(200).optional(),
});
export const slowModeSchema = z.object({ seconds: z.coerce.number().int().min(0).max(300) });
export const chatLockSchema = z.object({ locked: z.boolean() });

export const attachRecordingSchema = z
  .object({
    chapterId: uuidSchema,
    title: z.string().trim().min(3).max(200),
    /** Upload the recording to VdoCipher and give its id; in development the file can be used directly. */
    source: z.enum(['vdocipher', 'recording-file']),
    vdocipherVideoId: z.string().trim().max(100).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.source === 'vdocipher' && !v.vdocipherVideoId) {
      ctx.addIssue({
        code: 'custom',
        path: ['vdocipherVideoId'],
        message: 'Enter the VdoCipher video id.',
      });
    }
  });
