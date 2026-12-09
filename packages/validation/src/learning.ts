/**
 * Learning rules (SPEC §2.5, §2.6). Pure functions shared by the API (which enforces them) and
 * the tests. Positions and durations are in seconds.
 */
import { z } from 'zod';
import { QUIZ, VIDEO } from './constants.js';

// ---------------------------------------------------------------------------
// Watched segments
// ---------------------------------------------------------------------------

export type Segment = [number, number];

/** Adds a segment and merges overlapping or touching ones (within 1 second). Sorted output. */
export function mergeSegments(existing: readonly Segment[], add?: Segment | null): Segment[] {
  const all = [...existing, ...(add ? [add] : [])]
    .map(([a, b]) => [Math.min(a, b), Math.max(a, b)] as Segment)
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  const out: Segment[] = [];
  for (const [a, b] of all) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Unique seconds covered, never more than the video's duration. */
export function coveredSeconds(segments: readonly Segment[], durationSec: number): number {
  const total = segments.reduce(
    (sum, [a, b]) => sum + (Math.min(b, durationSec) - Math.max(a, 0)),
    0,
  );
  return Math.max(0, Math.min(Math.round(total), durationSec));
}

/** Seconds an honest heartbeat interval can add beyond real time × speed (network jitter). */
export const HEARTBEAT_TOLERANCE_SEC = 1;
/** The player reports every 10 seconds; longer gaps (pauses, sleep) are not counted as watching. */
export const HEARTBEAT_INTERVAL_SEC = VIDEO.HEARTBEAT_INTERVAL_SECONDS;
export const MAX_COUNTED_GAP_SEC = 15;

export interface HeartbeatInput {
  /** Position reported at the previous heartbeat of this session. */
  previousPosition: number;
  /** Position reported now. */
  position: number;
  /** Real seconds since the previous heartbeat (server clock). */
  realSeconds: number;
  /** Whether the player says it was playing during the interval. */
  playing: boolean;
  maxSpeed: number;
  /** Furthest point already watched (forward seeking is blocked beyond it). */
  furthest: number;
  durationSec: number;
}

export interface HeartbeatResult {
  /** The newly watched stretch, if the advance is plausible. */
  segment: Segment | null;
  /** Real time to add towards the plausibility check: only intervals of accepted watching count. */
  elapsed: number;
  furthest: number;
  /** Position the server accepts; the player is sent back here after a blocked seek. */
  acceptedPosition: number;
  seekBlocked: boolean;
}

/**
 * Judges one heartbeat. A forward move counts as watched only if it is no faster than real time
 * × the maximum speed; a jump past the furthest watched point is refused. Rewinding is allowed.
 */
export function applyHeartbeat(h: HeartbeatInput): HeartbeatResult {
  const position = Math.max(0, Math.min(h.position, h.durationSec));
  const real = Math.max(0, Math.min(h.realSeconds, MAX_COUNTED_GAP_SEC));
  const elapsed = h.playing ? real : 0;
  const maxAdvance = elapsed * h.maxSpeed * 1.1 + HEARTBEAT_TOLERANCE_SEC;
  const advance = position - h.previousPosition;

  if (advance > 0 && advance <= maxAdvance) {
    const segment: Segment = [h.previousPosition, position];
    return {
      segment,
      elapsed,
      furthest: Math.max(h.furthest, position),
      acceptedPosition: position,
      seekBlocked: false,
    };
  }
  if (advance > maxAdvance && position > h.furthest + HEARTBEAT_TOLERANCE_SEC) {
    // A jump into unwatched video: refused. The player returns to the furthest watched point.
    return {
      segment: null,
      elapsed: 0,
      furthest: h.furthest,
      acceptedPosition: h.furthest,
      seekBlocked: true,
    };
  }
  // A rewind, a pause, or a seek within what has already been watched.
  return {
    segment: null,
    elapsed: 0,
    furthest: h.furthest,
    acceptedPosition: position,
    seekBlocked: false,
  };
}

/**
 * SPEC §2.5: complete only when ≥ 98% of the duration has been watched AND the real time spent
 * playing is plausible (≥ duration ÷ maximum speed × 0.9).
 */
export function isVideoComplete(p: {
  watchedSeconds: number;
  elapsedSeconds: number;
  durationSec: number;
  maxSpeed: number;
}): boolean {
  if (p.durationSec <= 0) return false;
  return (
    p.watchedSeconds >= p.durationSec * VIDEO.COMPLETION_RATIO &&
    p.elapsedSeconds >= (p.durationSec / p.maxSpeed) * VIDEO.ELAPSED_TOLERANCE
  );
}

// ---------------------------------------------------------------------------
// Sequential unlocking
// ---------------------------------------------------------------------------

export interface UnlockItem {
  id: string;
  /** Optional items (plan decision D1) sit outside the unlock order. */
  isRequired: boolean;
  completed: boolean;
}

export type UnlockState = 'completed' | 'open' | 'locked';

/**
 * SPEC §2.5: in course order (chapters, then sub-chapters), a required item opens only when every
 * earlier required item is complete — so the first item of chapter K+1 waits for all of chapter K.
 * Optional items are always open to subscribers. Recomputed from the current structure (D2).
 */
export function unlockStates(items: readonly UnlockItem[]): Map<string, UnlockState> {
  const states = new Map<string, UnlockState>();
  let blocked = false;
  for (const item of items) {
    if (item.completed) states.set(item.id, 'completed');
    else if (!item.isRequired) states.set(item.id, 'open');
    else if (blocked) states.set(item.id, 'locked');
    else states.set(item.id, 'open');
    if (item.isRequired && !item.completed) blocked = true;
  }
  return states;
}

// ---------------------------------------------------------------------------
// Quiz
// ---------------------------------------------------------------------------

const { QUESTIONS_PER_ATTEMPT, PASS_MARK } = QUIZ;

/** Fisher–Yates with an injectable random source (crypto in the API, seeded in tests). */
export function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** SPEC §2.6: a fresh random 3 of the pool, each with its options shuffled. */
export function pickQuestions<Q extends { id: string; optionIds: readonly string[] }>(
  pool: readonly Q[],
  random: () => number,
): { questionId: string; optionOrder: string[] }[] {
  if (pool.length < QUESTIONS_PER_ATTEMPT) throw new Error('The quiz has fewer than 3 questions.');
  return shuffle(pool, random)
    .slice(0, QUESTIONS_PER_ATTEMPT)
    .map((q) => ({ questionId: q.id, optionOrder: shuffle(q.optionIds, random) }));
}

export const isQuizPassed = (correct: number) => correct >= PASS_MARK;

/**
 * After a failed attempt: the new count of consecutive failures, and whether the student must
 * watch the video again before the next attempt (SPEC §2.6, admin setting N).
 */
export function afterFailure(consecutiveFailures: number, failuresBeforeRewatch: number) {
  const failures = consecutiveFailures + 1;
  return { failures, rewatchRequired: failures >= failuresBeforeRewatch };
}

// ---------------------------------------------------------------------------
// Watermark
// ---------------------------------------------------------------------------

/** "+919820000011" → "98XXXXX011" (enough to identify a leak, not enough to call). */
export function maskMobile(e164: string): string {
  const digits = e164.replace(/\D/g, '').slice(-10);
  if (digits.length < 6) return 'XXXXXXXXXX';
  return `${digits.slice(0, 2)}${'X'.repeat(digits.length - 5)}${digits.slice(-3)}`;
}

// ---------------------------------------------------------------------------
// Request bodies
// ---------------------------------------------------------------------------

export const heartbeatSchema = z.object({
  position: z
    .number()
    .min(0)
    .max(24 * 3600),
  rate: z.number().min(0.25).max(16),
  playing: z.boolean(),
});

export const quizAnswerSchema = z.object({
  position: z.number().int().min(1).max(QUESTIONS_PER_ATTEMPT),
  optionId: z.uuid({ message: 'Choose an option.' }),
});
