import { z } from 'zod';
import { gstStateCodeSchema, indianMobileSchema, personNameSchema, professionSchema } from './common.js';

// ---------------------------------------------------------------------------
// Student account details (LEARN "Profile")
// ---------------------------------------------------------------------------

/**
 * What a student can change about themselves. The email address is not here (it is the sign-in
 * and must be re-verified) and the full name is accepted only until it is locked by the first
 * certificate (the API enforces that).
 */
export const profileUpdateSchema = z.object({
  fullName: personNameSchema,
  mobile: indianMobileSchema,
  stateCode: gstStateCodeSchema,
  profession: professionSchema,
});
export type ProfileUpdateInput = z.input<typeof profileUpdateSchema>;
export type ProfileUpdateData = z.output<typeof profileUpdateSchema>;

// ---------------------------------------------------------------------------
// Lecture notes
// ---------------------------------------------------------------------------

export const NOTE_MAX_LENGTH = 2000;

const noteBody = z
  .string()
  .trim()
  .min(1, 'Write something to save.')
  .max(NOTE_MAX_LENGTH, `Keep a note under ${NOTE_MAX_LENGTH.toLocaleString('en-IN')} characters.`);

export const noteCreateSchema = z.object({
  body: noteBody,
  /** Seconds into the lecture; omitted for a general note. */
  positionSec: z.number().int().min(0).max(86_400).optional(),
});
export type NoteCreateInput = z.input<typeof noteCreateSchema>;

export const noteUpdateSchema = z.object({ body: noteBody });
export type NoteUpdateInput = z.input<typeof noteUpdateSchema>;

/** "75" → "1:15", "3725" → "1:02:05". */
export function formatTimestamp(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

// ---------------------------------------------------------------------------
// Questions to the faculty (LEARN "Ask faculty" ↔ ADMIN "Student questions")
// ---------------------------------------------------------------------------

/** Matches Prisma's DoubtStatus enum. */
export const DOUBT_STATUSES = ['OPEN', 'ANSWERED', 'RESOLVED'] as const;
export type DoubtStatus = (typeof DOUBT_STATUSES)[number];

/** How a status reads to a student. */
export const DOUBT_STATUS_LABELS: Record<DoubtStatus, string> = {
  OPEN: 'Awaiting a reply',
  ANSWERED: 'Answered',
  RESOLVED: 'Resolved',
};

export const doubtCreateSchema = z.object({
  /** The lecture this is about; omit for a general question. */
  subChapterId: z.string().uuid().optional(),
  subject: z
    .string()
    .trim()
    .min(5, 'Give your question a short title (at least 5 characters).')
    .max(150, 'Keep the title under 150 characters.'),
  body: z
    .string()
    .trim()
    .min(15, 'Describe your question a little more (at least 15 characters).')
    .max(4000, 'Keep your question under 4,000 characters.'),
});
export type DoubtCreateInput = z.input<typeof doubtCreateSchema>;

/** A reply from either side of the thread. */
export const doubtReplySchema = z.object({
  body: z
    .string()
    .trim()
    .min(2, 'Write a reply.')
    .max(4000, 'Keep a reply under 4,000 characters.'),
});
export type DoubtReplyInput = z.input<typeof doubtReplySchema>;

/** ADMIN: change a question's status without replying (for example, close a duplicate). */
export const doubtStatusSchema = z.object({ status: z.enum(['OPEN', 'RESOLVED']) });
