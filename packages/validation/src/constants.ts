/**
 * Business constants fixed by docs/SPEC.md. Values that the spec makes admin-configurable
 * (failures before rewatch, max playback speed, device limit, ...) live in the Setting table;
 * the defaults below are what the seed writes there.
 */

/** SPEC §2.6 — quiz rules. */
export const QUIZ = {
  /** A quiz cannot be published with fewer (or more) than this many active questions. */
  POOL_SIZE: 6,
  OPTIONS_PER_QUESTION: 4,
  /** The server draws this many questions at random per attempt. */
  QUESTIONS_PER_ATTEMPT: 3,
  /** Minimum correct answers out of QUESTIONS_PER_ATTEMPT to pass. */
  PASS_MARK: 2,
} as const;

/** SPEC §2.5 — completion rule. */
export const VIDEO = {
  /** Share of the duration that must be watched (server-verified segments). */
  COMPLETION_RATIO: 0.98,
  /** Real elapsed time must be ≥ duration ÷ maxSpeed × this factor. */
  ELAPSED_TOLERANCE: 0.9,
  HEARTBEAT_INTERVAL_SECONDS: 10,
} as const;

/** SPEC §2.9 — chat limits. */
export const CHAT = {
  MAX_MESSAGE_LENGTH: 500,
  MIN_SECONDS_BETWEEN_MESSAGES: 3,
} as const;

/** SPEC §2.1 — session lifetimes. */
export const AUTH = {
  REMEMBER_ME_DAYS: 30,
  SESSION_IDLE_HOURS: 12,
  RESET_TOKEN_MINUTES: 30,
  PASSWORD_MIN_LENGTH: 10,
  PASSWORD_MAX_LENGTH: 128,
} as const;

/** Defaults written to the Setting table by the seed (admin-editable later). */
export const SETTING_DEFAULTS = {
  'quiz.failuresBeforeRewatch': 3,
  'playback.maxSpeed': 1.5,
  'playback.pauseOnHiddenTab': false,
  'auth.maxActiveSessions': 1,
  'gst.sacCode': '999293',
  'gst.rateBps': 1800,
  'pricing.defaultIncludesGst': true,
} as const;

export type SettingKey = keyof typeof SETTING_DEFAULTS;
