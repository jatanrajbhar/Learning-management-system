import { z } from 'zod';

/** Matches Prisma's FeedbackCategory enum. */
export const FEEDBACK_CATEGORIES = [
  'COURSE_CONTENT',
  'TEACHING',
  'LIVE_CLASSES',
  'PLATFORM',
  'OTHER',
] as const;

export const FEEDBACK_CATEGORY_LABELS: Record<(typeof FEEDBACK_CATEGORIES)[number], string> = {
  COURSE_CONTENT: 'Course content',
  TEACHING: 'Teaching',
  LIVE_CLASSES: 'Live classes',
  PLATFORM: 'The platform (site, player, dashboard)',
  OTHER: 'Something else',
};

/** Matches Prisma's FeedbackStatus enum. */
export const FEEDBACK_STATUSES = ['NEW', 'REVIEWED'] as const;

/** LEARN "Give feedback" form (student, signed in). */
export const feedbackSchema = z.object({
  category: z.enum(FEEDBACK_CATEGORIES, { message: 'Choose what this is about.' }),
  /** A course this feedback concerns, or omitted for feedback about the platform in general. */
  courseId: z.string().uuid().optional(),
  rating: z
    .number({ message: 'Rate your experience.' })
    .int()
    .min(1, 'Rate your experience.')
    .max(5, 'Rate your experience.'),
  message: z
    .string()
    .trim()
    .min(10, 'Tell us a little more (at least 10 characters).')
    .max(3000, 'Keep your message under 3,000 characters.'),
});
export type FeedbackInput = z.input<typeof feedbackSchema>;
export type FeedbackData = z.output<typeof feedbackSchema>;

/** ADMIN: mark feedback reviewed, with an optional internal note. */
export const feedbackReviewSchema = z.object({
  status: z.enum(FEEDBACK_STATUSES),
  adminNote: z
    .string()
    .trim()
    .max(2000, 'Keep the note under 2,000 characters.')
    .optional()
    .or(z.literal('').transform(() => undefined)),
});
export type FeedbackReviewInput = z.input<typeof feedbackReviewSchema>;
