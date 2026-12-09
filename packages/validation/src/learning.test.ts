import { describe, expect, it } from 'vitest';
import {
  afterFailure,
  applyHeartbeat,
  coveredSeconds,
  isQuizPassed,
  isVideoComplete,
  maskMobile,
  mergeSegments,
  pickQuestions,
  unlockStates,
  type HeartbeatInput,
  type Segment,
} from './learning.js';

/** Deterministic random source for repeatable shuffles. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
    return s / 2_147_483_648;
  };
}

describe('watched segments', () => {
  it('merges overlapping and touching segments', () => {
    expect(
      mergeSegments(
        [
          [0, 10],
          [30, 40],
        ],
        [9, 20],
      ),
    ).toEqual([
      [0, 20],
      [30, 40],
    ]);
    expect(mergeSegments([[0, 10]], [10.5, 15])).toEqual([[0, 15]]);
    expect(mergeSegments([[50, 60]], [0, 5])).toEqual([
      [0, 5],
      [50, 60],
    ]);
  });

  it('counts each second once, capped at the duration', () => {
    const segs: Segment[] = mergeSegments([
      [0, 100],
      [50, 150],
    ]);
    expect(coveredSeconds(segs, 600)).toBe(150);
    expect(coveredSeconds([[0, 700]], 600)).toBe(600);
    expect(coveredSeconds([], 600)).toBe(0);
  });
});

describe('heartbeats (no-skip rule, SPEC §2.5)', () => {
  const base: HeartbeatInput = {
    previousPosition: 100,
    position: 115,
    realSeconds: 10,
    playing: true,
    maxSpeed: 1.5,
    furthest: 100,
    durationSec: 1200,
  };

  it('counts an advance that real time at the maximum speed allows', () => {
    const r = applyHeartbeat(base);
    expect(r.segment).toEqual([100, 115]);
    expect(r.elapsed).toBe(10);
    expect(r.furthest).toBe(115);
    expect(r.seekBlocked).toBe(false);
  });

  it('refuses a jump into unwatched video and sends the player back', () => {
    const r = applyHeartbeat({ ...base, position: 400 });
    expect(r).toMatchObject({
      segment: null,
      seekBlocked: true,
      acceptedPosition: 100,
      furthest: 100,
    });
  });

  it('refuses faster-than-allowed playback (e.g. 4× when the maximum is 1.5×)', () => {
    const r = applyHeartbeat({ ...base, position: 140 });
    expect(r.segment).toBeNull();
    expect(r.seekBlocked).toBe(true);
  });

  it('allows rewinding and seeking within what has been watched, without counting it', () => {
    const back = applyHeartbeat({ ...base, previousPosition: 300, position: 50, furthest: 300 });
    expect(back).toMatchObject({ segment: null, seekBlocked: false, acceptedPosition: 50 });
    const within = applyHeartbeat({ ...base, previousPosition: 50, position: 290, furthest: 300 });
    expect(within).toMatchObject({ segment: null, seekBlocked: false, acceptedPosition: 290 });
  });

  it('counts real time only for accepted watching (a refused jump or a stall adds none)', () => {
    expect(applyHeartbeat({ ...base, position: 400 }).elapsed).toBe(0);
    expect(applyHeartbeat({ ...base, position: 100 }).elapsed).toBe(0);
    expect(
      applyHeartbeat({ ...base, previousPosition: 300, position: 50, furthest: 300 }).elapsed,
    ).toBe(0);
  });

  it('does not count paused time, or long gaps, as watching', () => {
    expect(applyHeartbeat({ ...base, playing: false, position: 100 }).elapsed).toBe(0);
    expect(applyHeartbeat({ ...base, realSeconds: 600, position: 110 }).elapsed).toBe(15);
  });
});

describe('completion rule (98% and plausible elapsed time)', () => {
  const duration = 1200;
  it('needs 98% watched', () => {
    expect(
      isVideoComplete({
        watchedSeconds: 1176,
        elapsedSeconds: 800,
        durationSec: duration,
        maxSpeed: 1.5,
      }),
    ).toBe(true);
    expect(
      isVideoComplete({
        watchedSeconds: 1175,
        elapsedSeconds: 800,
        durationSec: duration,
        maxSpeed: 1.5,
      }),
    ).toBe(false);
  });

  it('needs real time of at least duration ÷ max speed × 0.9 (defeats faked heartbeats)', () => {
    // 1200 s at 1.5× = 800 s; 90% of that is 720 s.
    expect(
      isVideoComplete({
        watchedSeconds: 1200,
        elapsedSeconds: 720,
        durationSec: duration,
        maxSpeed: 1.5,
      }),
    ).toBe(true);
    expect(
      isVideoComplete({
        watchedSeconds: 1200,
        elapsedSeconds: 719,
        durationSec: duration,
        maxSpeed: 1.5,
      }),
    ).toBe(false);
  });

  it('cannot complete by faking a fast run of heartbeats', () => {
    // A client claiming 1.5× progress every second of real time for 100 heartbeats.
    let progress = { furthest: 0, segments: [] as Segment[], elapsed: 0 };
    for (let i = 0; i < 100; i++) {
      const r = applyHeartbeat({
        previousPosition: progress.furthest,
        position: progress.furthest + 12,
        realSeconds: 1,
        playing: true,
        maxSpeed: 1.5,
        furthest: progress.furthest,
        durationSec: duration,
      });
      progress = {
        furthest: r.furthest,
        segments: mergeSegments(progress.segments, r.segment),
        elapsed: progress.elapsed + r.elapsed,
      };
    }
    const watched = coveredSeconds(progress.segments, duration);
    expect(
      isVideoComplete({
        watchedSeconds: watched,
        elapsedSeconds: progress.elapsed,
        durationSec: duration,
        maxSpeed: 1.5,
      }),
    ).toBe(false);
  });
});

describe('sequential unlocking', () => {
  const item = (id: string, completed = false, isRequired = true) => ({
    id,
    completed,
    isRequired,
  });

  it('opens only the first incomplete required item', () => {
    const s = unlockStates([item('1.1', true), item('1.2'), item('1.3'), item('2.1')]);
    expect([...s.values()]).toEqual(['completed', 'open', 'locked', 'locked']);
  });

  it('the first item of the next chapter waits for every item of the previous chapter', () => {
    const s = unlockStates([
      item('1.1', true),
      item('1.2', true),
      item('1.3', true),
      item('2.1'),
      item('2.2'),
    ]);
    expect(s.get('2.1')).toBe('open');
    expect(s.get('2.2')).toBe('locked');
  });

  it('optional items (D1) are always open and never block the order', () => {
    const s = unlockStates([item('1.1'), item('rec', false, false), item('1.2')]);
    expect(s.get('rec')).toBe('open');
    expect(s.get('1.2')).toBe('locked');
    const after = unlockStates([item('1.1', true), item('rec', false, false), item('1.2')]);
    expect(after.get('1.2')).toBe('open');
  });

  it('a required item inserted earlier re-locks later ones (recomputed from the structure, D2)', () => {
    const s = unlockStates([item('1.1', true), item('new'), item('1.2', true), item('1.3')]);
    expect(s.get('new')).toBe('open');
    expect(s.get('1.2')).toBe('completed');
    expect(s.get('1.3')).toBe('locked');
  });
});

describe('quiz rules (SPEC §2.6)', () => {
  const pool = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({
    id,
    optionIds: [`${id}1`, `${id}2`, `${id}3`, `${id}4`],
  }));

  it('draws 3 different questions from the 6, each with its own options shuffled', () => {
    const picked = pickQuestions(pool, seeded(7));
    expect(picked).toHaveLength(3);
    expect(new Set(picked.map((p) => p.questionId)).size).toBe(3);
    for (const p of picked) {
      const q = pool.find((x) => x.id === p.questionId)!;
      expect([...p.optionOrder].sort()).toEqual([...q.optionIds].sort());
    }
  });

  it('gives a fresh random set on each attempt, and every question gets drawn over time', () => {
    const random = seeded(42);
    const seen = new Set<string>();
    const sets = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const ids = pickQuestions(pool, random).map((p) => p.questionId);
      ids.forEach((id) => seen.add(id));
      sets.add([...ids].sort().join(''));
    }
    expect(seen.size).toBe(6);
    expect(sets.size).toBeGreaterThan(5);
  });

  it('refuses a pool smaller than 3', () => {
    expect(() => pickQuestions(pool.slice(0, 2), seeded(1))).toThrow();
  });

  it('passes with at least 2 of 3', () => {
    expect([0, 1, 2, 3].map(isQuizPassed)).toEqual([false, false, true, true]);
  });

  it('requires a rewatch after N consecutive failures', () => {
    expect(afterFailure(0, 3)).toEqual({ failures: 1, rewatchRequired: false });
    expect(afterFailure(1, 3)).toEqual({ failures: 2, rewatchRequired: false });
    expect(afterFailure(2, 3)).toEqual({ failures: 3, rewatchRequired: true });
    expect(afterFailure(0, 1)).toEqual({ failures: 1, rewatchRequired: true });
  });
});

describe('watermark', () => {
  it('masks the mobile number', () => {
    expect(maskMobile('+919820000011')).toBe('98XXXXX011');
    expect(maskMobile('9820000011')).toBe('98XXXXX011');
  });
});
