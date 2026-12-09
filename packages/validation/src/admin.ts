import { z } from 'zod';
import {
  emailSchema,
  gstinSchema,
  gstStateCodeSchema,
  couponCodeSchema,
  personNameSchema,
} from './common.js';
import { QUIZ } from './constants.js';

// ---------------------------------------------------------------------------
// Permissions catalogue (SPEC §3 roles). Roles hold a list of these strings;
// "*" grants everything and "area.*" grants every permission in an area.
// ---------------------------------------------------------------------------

export const PERMISSIONS = {
  'courses.read': 'View courses, chapters, sub-chapters and quizzes',
  'courses.write': 'Create and edit courses, chapters, sub-chapters, videos and PDFs',
  'quizzes.write': 'Edit and publish quizzes',
  'faculty.write': 'Edit faculty profiles and photographs',
  'coupons.read': 'View coupons and their usage',
  'coupons.write': 'Create and edit coupons',
  'content.write': 'Edit FAQs and draft legal pages',
  'legal.publish': 'Publish legal page versions',
  'enquiries.read': 'Read enquiries from the public site',
  'enquiries.write': 'Reply to, assign and close enquiries',
  'feedback.read': 'Read student feedback',
  'feedback.write': 'Mark student feedback as reviewed and add a note',
  'doubts.read': 'Read questions students ask the faculty',
  'doubts.write': 'Answer and close student questions',
  'students.read': 'View students and their progress',
  'students.write': 'Grant access, block students and correct certificate names',
  'payments.read': 'View payments and invoices',
  'payments.refund': 'Issue refunds and credit notes',
  'live.host': 'Host live classes',
  'live.moderate': 'Moderate live-class chat',
  'analytics.read': 'View dashboards and reports',
  'settings.write': 'Change company, GST, quiz, playback and security settings',
  'admins.manage': 'Create staff accounts, change roles and reset two-factor',
  'audit.read': 'View the audit log',
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const PERMISSION_KEYS = Object.keys(PERMISSIONS) as [Permission, ...Permission[]];

export const permissionSchema = z.union([z.literal('*'), z.enum(PERMISSION_KEYS)]);

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

export const uuidSchema = z.uuid({ message: 'Invalid id.' });

/** New display order: every id of the list, in order. */
export const reorderSchema = z.object({
  ids: z.array(uuidSchema).min(1).max(500),
});

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lower-case letters, digits and single hyphens.')
  .max(80);

export const contentStatusSchema = z.enum(['DRAFT', 'PUBLISHED']);

/** Rupees as typed in a form (e.g. "14999" or "14,999.50") → integer paise. */
export const rupeesToPaise = z
  .union([z.number(), z.string()])
  .transform((v) => (typeof v === 'number' ? v : Number(v.replace(/[,\s₹]/g, ''))))
  .pipe(
    z
      .number({ message: 'Enter an amount in rupees.' })
      .nonnegative('Must not be negative.')
      .max(10_000_000),
  )
  .transform((rupees) => Math.round(rupees * 100));

// ---------------------------------------------------------------------------
// Courses, chapters, sub-chapters
// ---------------------------------------------------------------------------

export const courseInputSchema = z.object({
  title: z.string().trim().min(3, 'Enter a title.').max(160),
  slug: slugSchema,
  subtitle: optionalText(240),
  description: z.string().trim().min(20, 'Write at least a sentence (20 characters).').max(4000),
  priceRupees: rupeesToPaise,
  priceIncludesGst: z.boolean(),
  validityDays: z.coerce.number().int().min(1, 'At least one day.').max(1825),
  facultyIds: z.array(uuidSchema).max(20).default([]),
});
export type CourseInput = z.input<typeof courseInputSchema>;

export const courseStatusSchema = z.object({ status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']) });

export const chapterInputSchema = z.object({
  title: z.string().trim().min(3, 'Enter a title.').max(160),
  summary: optionalText(600),
  status: contentStatusSchema.default('DRAFT'),
});
export type ChapterInput = z.input<typeof chapterInputSchema>;

export const subChapterInputSchema = z.object({
  title: z.string().trim().min(3, 'Enter a title.').max(160),
  summary: optionalText(600),
  isRequired: z.boolean().default(true),
  status: contentStatusSchema.default('DRAFT'),
});
export type SubChapterInput = z.input<typeof subChapterInputSchema>;

/** Move a sub-chapter into another chapter (it is placed last). */
export const moveSubChapterSchema = z.object({ chapterId: uuidSchema });

export const videoLinkSchema = z
  .object({
    provider: z.enum(['VDOCIPHER', 'DEV_LOCAL']),
    externalId: z
      .string()
      .trim()
      .min(3, 'Enter the video id.')
      .max(200)
      .regex(/^[A-Za-z0-9/_.-]+$/, 'Use the id exactly as shown by the video host.'),
    /** Required when it cannot be read from VdoCipher (no API secret, or the dev provider). */
    durationMinutes: z.coerce.number().positive().max(600).optional(),
    title: optionalText(200),
  })
  .refine((v) => v.provider !== 'DEV_LOCAL' || v.durationMinutes !== undefined, {
    path: ['durationMinutes'],
    message: 'Enter the running time in minutes.',
  });
export type VideoLinkInput = z.input<typeof videoLinkSchema>;

export const resourceTitleSchema = z.object({
  title: z.string().trim().min(2, 'Enter a title.').max(160),
});

export const RESOURCE_MAX_BYTES = 25 * 1024 * 1024;
export const PHOTO_MAX_BYTES = 3 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Quiz builder (SPEC §2.6)
// ---------------------------------------------------------------------------

export const quizOptionSchema = z.object({
  id: uuidSchema.optional(),
  text: z.string().trim().min(1, 'Enter the option text.').max(400),
  isCorrect: z.boolean(),
});

export const quizQuestionSchema = z
  .object({
    id: uuidSchema.optional(),
    prompt: z.string().trim().min(10, 'Write the question (at least 10 characters).').max(1000),
    explanation: optionalText(1500),
    options: z
      .array(quizOptionSchema)
      .length(
        QUIZ.OPTIONS_PER_QUESTION,
        `Each question needs exactly ${QUIZ.OPTIONS_PER_QUESTION} options.`,
      ),
  })
  .superRefine((q, ctx) => {
    const correct = q.options.filter((o) => o.isCorrect).length;
    if (correct !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'Mark exactly one option as correct.',
      });
    }
    const texts = q.options.map((o) => o.text.trim().toLowerCase());
    if (new Set(texts).size !== texts.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'Options must all be different.',
      });
    }
  });

/** Draft saves may have fewer than six questions; publishing requires exactly six. */
export const quizSaveSchema = z.object({
  questions: z
    .array(quizQuestionSchema)
    .max(QUIZ.POOL_SIZE, `A quiz has at most ${QUIZ.POOL_SIZE} questions.`),
});
export type QuizSaveInput = z.input<typeof quizSaveSchema>;

// ---------------------------------------------------------------------------
// Faculty
// ---------------------------------------------------------------------------

export const facultyInputSchema = z.object({
  name: z.string().trim().min(2, 'Enter a name.').max(120),
  slug: slugSchema,
  designation: z.string().trim().min(2, 'Enter a designation.').max(200),
  bio: z.string().trim().min(20, 'Write a short biography (20 characters or more).').max(3000),
  published: z.boolean().default(false),
});
export type FacultyInput = z.input<typeof facultyInputSchema>;

// ---------------------------------------------------------------------------
// Coupons
// ---------------------------------------------------------------------------

const optionalDate = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v, ctx) => {
    if (!v) return null;
    const date = new Date(v);
    if (Number.isNaN(date.getTime())) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid date and time.' });
      return z.NEVER;
    }
    return date;
  });

const optionalRupees = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v) => (v === '' || v === null || v === undefined ? null : v))
  .pipe(z.union([z.null(), rupeesToPaise]));

const optionalCount = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v) => (v === '' || v === null || v === undefined ? null : Number(v)))
  .pipe(z.union([z.null(), z.number().int().min(1, 'At least 1.').max(1_000_000)]));

export const couponInputSchema = z
  .object({
    code: couponCodeSchema,
    description: optionalText(200),
    type: z.enum(['PERCENT', 'FLAT']),
    /** PERCENT: whole percent. FLAT: rupees (stored as paise). */
    value: z.coerce.number().positive('Enter a value above zero.'),
    maxDiscountRupees: optionalRupees,
    minOrderRupees: optionalRupees,
    validFrom: optionalDate,
    validUntil: optionalDate,
    usageLimit: optionalCount,
    perUserLimit: z.coerce.number().int().min(1).max(100).default(1),
    firstPurchaseOnly: z.boolean().default(false),
    showOnPricing: z.boolean().default(false),
    appliesToAllCourses: z.boolean().default(true),
    courseIds: z.array(uuidSchema).max(100).default([]),
    active: z.boolean().default(true),
  })
  .superRefine((c, ctx) => {
    if (c.type === 'PERCENT' && (!Number.isInteger(c.value) || c.value > 100)) {
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: 'A percentage must be a whole number from 1 to 100.',
      });
    }
    if (c.type === 'FLAT' && c.maxDiscountRupees !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['maxDiscountRupees'],
        message: 'A cap applies to percentage coupons only.',
      });
    }
    if (c.validFrom && c.validUntil && c.validUntil <= c.validFrom) {
      ctx.addIssue({
        code: 'custom',
        path: ['validUntil'],
        message: 'The end must be after the start.',
      });
    }
    if (!c.appliesToAllCourses && c.courseIds.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['courseIds'], message: 'Choose at least one course.' });
    }
  });
export type CouponInput = z.input<typeof couponInputSchema>;

// ---------------------------------------------------------------------------
// FAQ and legal CMS
// ---------------------------------------------------------------------------

export const faqCategoryInputSchema = z.object({
  name: z.string().trim().min(2, 'Enter a name.').max(80),
  slug: slugSchema,
});

export const faqInputSchema = z.object({
  categoryId: uuidSchema,
  question: z.string().trim().min(8, 'Write the question.').max(300),
  answer: z.string().trim().min(10, 'Write the answer.').max(4000),
  published: z.boolean().default(false),
});
export type FaqInput = z.input<typeof faqInputSchema>;

export const legalDocumentMetaSchema = z.object({
  title: z.string().trim().min(3).max(160),
  summary: optionalText(300),
});

export const legalVersionBodySchema = z.object({
  body: z.string().trim().min(50, 'The document is too short.').max(100_000),
  changeSummary: optionalText(300),
});

export const legalPublishSchema = z.object({
  /** Unticked: the page keeps the "DRAFT — to be reviewed by legal counsel" notice. */
  reviewedByCounsel: z.boolean(),
  effectiveFrom: optionalDate,
});

// ---------------------------------------------------------------------------
// Enquiries inbox
// ---------------------------------------------------------------------------

export const enquiryUpdateSchema = z.object({
  status: z.enum(['NEW', 'REPLIED', 'CLOSED']).optional(),
  assignedToAdminId: uuidSchema.nullable().optional(),
});

export const enquiryNoteSchema = z.object({
  body: z.string().trim().min(1, 'Write a note.').max(4000),
});

export const enquiryReplySchema = z.object({
  subject: z.string().trim().min(3, 'Enter a subject.').max(200),
  body: z.string().trim().min(10, 'Write a reply.').max(8000),
  /** Close the enquiry after sending. */
  close: z.boolean().default(false),
});

// ---------------------------------------------------------------------------
// Settings (SPEC §3 Settings)
// ---------------------------------------------------------------------------

const ipRule = z
  .string()
  .trim()
  .regex(
    /^(\d{1,3}\.){3}\d{1,3}(\/([0-9]|[12][0-9]|3[0-2]))?$|^[0-9a-f:]+$/i,
    'Use an IPv4 address, an IPv4 range like 203.0.113.0/24, or an IPv6 address.',
  );

export const settingsSchema = z.object({
  company: z.object({
    legalName: z.string().trim().min(2, 'Enter the legal name.').max(200),
    gstin: z.union([gstinSchema, z.literal('')]),
    address: z.string().trim().min(5, 'Enter the registered address.').max(400),
    stateCode: gstStateCodeSchema,
  }),
  grievanceOfficer: z.object({
    name: personNameSchema,
    email: emailSchema,
    phone: z.string().trim().min(6, 'Enter a phone number.').max(40),
  }),
  gst: z.object({
    sacCode: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'SAC codes have six digits.'),
    rateBps: z.coerce.number().int().min(0).max(2800),
  }),
  quiz: z.object({ failuresBeforeRewatch: z.coerce.number().int().min(1).max(10) }),
  playback: z.object({
    maxSpeed: z.coerce
      .number()
      .refine((v) => [1, 1.25, 1.5, 1.75, 2].includes(v), 'Choose 1×, 1.25×, 1.5×, 1.75× or 2×.'),
    pauseOnHiddenTab: z.boolean(),
  }),
  auth: z.object({ maxActiveSessions: z.coerce.number().int().min(1).max(5) }),
  security: z.object({ adminIpAllowList: z.array(ipRule).max(50) }),
  certificate: z.object({
    signatoryName: z.string().trim().max(120),
    signatoryTitle: z.string().trim().max(120),
  }),
  /** Words masked in live chat, in addition to the built-in list (plan decision D12). */
  chat: z.object({
    blockedWords: z.array(z.string().trim().toLowerCase().min(2).max(40)).max(300),
  }),
});
export type SettingsInput = z.input<typeof settingsSchema>;
export type SettingsData = z.output<typeof settingsSchema>;

// ---------------------------------------------------------------------------
// Staff and roles
// ---------------------------------------------------------------------------

export const adminCreateSchema = z.object({
  fullName: personNameSchema,
  email: emailSchema,
  roleId: uuidSchema,
});

export const adminUpdateSchema = z.object({
  fullName: personNameSchema.optional(),
  roleId: uuidSchema.optional(),
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
});

export const roleInputSchema = z.object({
  name: z.string().trim().min(2, 'Enter a name.').max(60),
  description: optionalText(200),
  permissions: z.array(z.enum(PERMISSION_KEYS)).max(PERMISSION_KEYS.length),
});

export const auditQuerySchema = z.object({
  adminUserId: uuidSchema.optional(),
  action: z.string().trim().max(80).optional(),
  entityType: z.string().trim().max(80).optional(),
  before: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
