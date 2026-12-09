/**
 * Local development seed. Wipes every table and recreates a known dataset:
 *  - roles (Super Admin, Faculty, Support), a super admin and a faculty login
 *  - one published course: 2 chapters × 3 sub-chapters, 6 questions each
 *  - 13 students covering every access state, with quiz history built so that each
 *    leaderboard tie-break (SPEC §2.7) is exercised — expected order documented below
 *  - coupons, FAQs, draft legal pages, settings, a past and an upcoming live class,
 *    referrals (with disabled reward rules) and sample enquiries
 *
 * Refuses to run when NODE_ENV=production.
 */
import { randomBytes } from 'node:crypto';
import { argon2id, hash } from 'argon2';
import { config } from 'dotenv';
import {
  computePrice,
  documentNumber,
  financialYear,
  istYear,
  orderReference,
  REFERRAL_CODE_ALPHABET,
  SETTING_DEFAULTS,
  taxModeFor,
} from '@codeforge/validation';
import { createPrismaClient, Prisma, Profession } from '../src/index.js';
import { LEGAL_DRAFTS } from './legal-drafts.js';
import { SYSTEM_ROLES } from './roles.js';
import {
  DEMO_CHAPTERS,
  DEMO_COURSE,
  FAQ_SEED,
  LEGAL_DOCUMENTS,
  PLANNED_CHAPTERS,
} from './seed-data.js';

config({ path: '.env', quiet: true });

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed: NODE_ENV=production.');
  process.exit(1);
}

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error('DATABASE_URL is not set (copy packages/db/.env.example to packages/db/.env).');
  process.exit(1);
}

const prisma = createPrismaClient({ connectionString: DATABASE_URL });

// ---------------------------------------------------------------------------
// Deterministic helpers
// ---------------------------------------------------------------------------

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(20261120);

function shuffle<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy;
}

const usedReferralCodes = new Set<string>();
function referralCode(): string {
  for (;;) {
    let code = '';
    for (let i = 0; i < 8; i++)
      code += REFERRAL_CODE_ALPHABET[Math.floor(rng() * REFERRAL_CODE_ALPHABET.length)];
    if (!usedReferralCodes.has(code)) {
      usedReferralCodes.add(code);
      return code;
    }
  }
}

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date();
const daysFrom = (base: Date, days: number) => new Date(base.getTime() + days * DAY);
const minutesFrom = (base: Date, minutes: number) => new Date(base.getTime() + minutes * 60 * 1000);

// ---------------------------------------------------------------------------
// Students. firstScores[i] = correct answers (0–3) on the FIRST attempt of sub-chapter i.
// A first attempt below 2 is followed by a passing retake unless `stuck` is set.
//
// Expected all-time leaderboard (points, accuracy, completed, time reached):
//   1 Aditi 17 · 2 Sneha 14 (reached earlier) · 3 Rahul 14 · 4 Priya 12 (100%) · 5 Imran 12 (80%)
//   6 Kavya 6 (100%) · 7 Vikram 6 (67%) · 8 Farah 5 · 9 Meera 3 (2 completed) · 10 Arjun 3 (1 completed)
//   Not listed: Neha (no attempts), Rohan (not subscribed), Test Account (isTest), Dev Excluded (excluded).
// ---------------------------------------------------------------------------

type Access = 'active' | 'expired' | 'none';
interface StudentPlan {
  fullName: string;
  email: string;
  mobile: string;
  stateCode: string;
  profession: Profession;
  access: Access;
  /** Days before now when the student started. */
  startedDaysAgo: number;
  firstScores: number[];
  /** Last sub-chapter: video watched, quiz failed `stuck` times, not passed. */
  stuck?: number;
  isTest?: boolean;
  leaderboardExcluded?: boolean;
  nickname?: string;
}

const STUDENTS: StudentPlan[] = [
  {
    fullName: 'Aditi Rao',
    email: 'aditi.rao@example.com',
    mobile: '+919820000001',
    stateCode: '27',
    profession: Profession.SOFTWARE_DEVELOPER,
    access: 'active',
    startedDaysAgo: 40,
    firstScores: [3, 3, 3, 2, 3, 3],
  },
  {
    fullName: 'Rahul Mehta',
    email: 'rahul.mehta@example.com',
    mobile: '+919820000002',
    stateCode: '24',
    profession: Profession.CS_STUDENT,
    access: 'active',
    startedDaysAgo: 30,
    firstScores: [3, 2, 3, 3, 3],
  },
  {
    fullName: 'Sneha Iyer',
    email: 'sneha.iyer@example.com',
    mobile: '+919820000003',
    stateCode: '33',
    profession: Profession.CAREER_SWITCHER,
    access: 'active',
    startedDaysAgo: 36,
    firstScores: [3, 3, 2, 3, 3],
    nickname: 'S. Iyer',
  },
  {
    fullName: 'Imran Shaikh',
    email: 'imran.shaikh@example.com',
    mobile: '+919820000004',
    stateCode: '27',
    profession: Profession.FREELANCER,
    access: 'active',
    startedDaysAgo: 28,
    firstScores: [2, 3, 3, 1, 3],
  },
  {
    fullName: 'Priya Nair',
    email: 'priya.nair@example.com',
    mobile: '+919820000005',
    stateCode: '32',
    profession: Profession.SOFTWARE_DEVELOPER,
    access: 'active',
    startedDaysAgo: 25,
    firstScores: [3, 3, 3, 3],
  },
  {
    fullName: 'Vikram Singh',
    email: 'vikram.singh@example.com',
    mobile: '+919820000006',
    stateCode: '07',
    profession: Profession.IT_PROFESSIONAL,
    access: 'active',
    startedDaysAgo: 20,
    firstScores: [1, 2, 3],
  },
  {
    fullName: 'Kavya Reddy',
    email: 'kavya.reddy@example.com',
    mobile: '+919820000007',
    stateCode: '36',
    profession: Profession.STUDENT,
    access: 'active',
    startedDaysAgo: 12,
    firstScores: [3, 3],
  },
  {
    fullName: 'Meera Joshi',
    email: 'meera.joshi@example.com',
    mobile: '+919820000008',
    stateCode: '27',
    profession: Profession.BOOTCAMP_GRADUATE,
    access: 'active',
    startedDaysAgo: 15,
    firstScores: [2, 1],
  },
  {
    fullName: 'Arjun Patel',
    email: 'arjun.patel@example.com',
    mobile: '+919820000009',
    stateCode: '24',
    profession: Profession.CS_STUDENT,
    access: 'active',
    startedDaysAgo: 14,
    firstScores: [2, 1],
    stuck: 2,
  },
  {
    fullName: 'Neha Gupta',
    email: 'neha.gupta@example.com',
    mobile: '+919820000010',
    stateCode: '09',
    profession: Profession.CAREER_SWITCHER,
    access: 'active',
    startedDaysAgo: 3,
    firstScores: [],
  },
  {
    fullName: 'Rohan Das',
    email: 'rohan.das@example.com',
    mobile: '+919820000011',
    stateCode: '19',
    profession: Profession.OTHER,
    access: 'none',
    startedDaysAgo: 5,
    firstScores: [],
  },
  {
    fullName: 'Farah Khan',
    email: 'farah.khan@example.com',
    mobile: '+919820000012',
    stateCode: '29',
    profession: Profession.SOFTWARE_DEVELOPER,
    access: 'expired',
    startedDaysAgo: 400,
    firstScores: [3, 2],
  },
  {
    fullName: 'Test Account',
    email: 'test.student@example.com',
    mobile: '+919820000013',
    stateCode: '27',
    profession: Profession.OTHER,
    access: 'active',
    startedDaysAgo: 10,
    firstScores: [3, 3, 3],
    isTest: true,
  },
  {
    fullName: 'Dev Excluded',
    email: 'excluded.student@example.com',
    mobile: '+919820000014',
    stateCode: '27',
    profession: Profession.OTHER,
    access: 'active',
    startedDaysAgo: 9,
    firstScores: [3, 3, 3, 3],
    leaderboardExcluded: true,
  },
];

// ---------------------------------------------------------------------------

async function wipe() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  const list = tables.map((t) => `"public"."${t.tablename}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

async function main() {
  const adminEmail = process.env.SEED_ADMIN_EMAIL ?? 'admin@codeforge.local';
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'Admin-Local-Only-2026';
  const studentPassword = process.env.SEED_STUDENT_PASSWORD ?? 'Student-Local-Only-2026';

  console.info('Wiping tables…');
  await wipe();

  // ----- Roles & staff ------------------------------------------------------
  const roles = await Promise.all(
    SYSTEM_ROLES.map((r) =>
      prisma.role.create({ data: { ...r, permissions: [...r.permissions], isSystem: true } }),
    ),
  );
  const superRole = roles[0]!;
  const facultyRole = roles[1]!;

  const [adminHash, facultyHash, studentHash] = await Promise.all([
    hash(adminPassword, { type: argon2id }),
    hash(adminPassword, { type: argon2id }),
    hash(studentPassword, { type: argon2id }),
  ]);

  // TOTP is enrolled on first login (Phase 2), so totpSecretEnc is left empty here.
  const superAdmin = await prisma.adminUser.create({
    data: {
      email: adminEmail,
      passwordHash: adminHash,
      fullName: 'Academy Administrator',
      roleId: superRole.id,
    },
  });
  const facultyAdmin = await prisma.adminUser.create({
    data: {
      email: 'faculty@codeforge.local',
      passwordHash: facultyHash,
      fullName: 'Faculty Member (placeholder)',
      roleId: facultyRole.id,
      facultyProfile: {
        create: {
          slug: 'faculty-placeholder',
          name: '[Faculty name]',
          designation: '[Designation — e.g. Senior Full-Stack Engineer]',
          bio: '[Short professional biography: years in industry, companies and products built, areas of the stack taught.]',
          published: true,
        },
      },
    },
    include: { facultyProfile: true },
  });

  // ----- Settings -----------------------------------------------------------
  const settings: Record<string, Prisma.InputJsonValue> = {
    ...SETTING_DEFAULTS,
    'company.legalName': '[Legal entity name] (placeholder)',
    'company.gstin': '[GSTIN] (placeholder)',
    'company.address': '[Registered address] (placeholder)',
    'company.stateCode': '27',
    'company.isPlaceholder': true,
    'company.grievanceOfficer': {
      name: '[Name]',
      email: 'grievance@webwrightacademy.com',
      phone: '[Phone]',
    },
    'certificate.signatoryName': '[Signatory name]',
    'certificate.signatoryTitle': '[Director]',
    'certificate.signatureKey': '',
    'certificate.sealKey': '',
    'security.adminIpAllowList': [],
  };
  await prisma.setting.createMany({
    data: Object.entries(settings).map(([key, value]) => ({
      key,
      value,
      updatedByAdminId: superAdmin.id,
    })),
  });

  // ----- Course -------------------------------------------------------------
  const publishedAt = daysFrom(NOW, -60);
  const course = await prisma.course.create({
    data: {
      ...DEMO_COURSE,
      status: 'PUBLISHED',
      priceIncludesGst: true,
      publishedAt,
      faculty: { create: { facultyId: facultyAdmin.facultyProfile!.id, position: 0 } },
      chapters: {
        create: DEMO_CHAPTERS.map((chapter, ci) => ({
          position: ci + 1,
          title: chapter.title,
          summary: chapter.summary,
          status: 'PUBLISHED',
          subChapters: {
            create: chapter.subChapters.map((sub, si) => ({
              position: si + 1,
              title: sub.title,
              summary: sub.summary,
              status: 'PUBLISHED',
              video: {
                create: {
                  provider: 'DEV_LOCAL',
                  externalId: `dev/videos/chapter-${ci + 1}-${si + 1}.mp4`,
                  title: sub.title,
                  durationSec: sub.durationSec,
                  status: 'READY',
                },
              },
              quiz: {
                create: {
                  status: 'PUBLISHED',
                  publishedAt,
                  questions: {
                    create: sub.questions.map((q, qi) => ({
                      position: qi + 1,
                      prompt: q.prompt,
                      explanation: q.explanation,
                      options: {
                        create: q.options.map((text, oi) => ({
                          position: oi + 1,
                          text,
                          isCorrect: oi === q.correct,
                        })),
                      },
                    })),
                  },
                },
              },
            })),
          },
        })),
      },
    },
  });

  await prisma.contentBlock.create({
    data: { key: `course:${course.slug}:planned-chapters`, data: PLANNED_CHAPTERS },
  });

  const subChapters = await prisma.subChapter.findMany({
    where: { chapter: { courseId: course.id } },
    orderBy: [{ chapter: { position: 'asc' } }, { position: 'asc' }],
    include: {
      video: true,
      quiz: {
        include: { questions: { include: { options: true }, orderBy: { position: 'asc' } } },
      },
    },
  });

  // ----- Legal documents: first drafts for India (prisma/legal-drafts.ts) ----
  // Unpublished drafts: the public site shows them with the "DRAFT — to be reviewed by legal
  // counsel" notice until a reviewed version is published from ADMIN.
  const legalVersions = new Map<string, string>();
  for (const [index, slug] of LEGAL_DOCUMENTS.entries()) {
    const draft = LEGAL_DRAFTS[slug]!;
    const doc = await prisma.legalDocument.create({
      data: {
        slug,
        title: draft.title,
        summary: draft.summary,
        position: index,
        versions: {
          create: {
            version: 1,
            isDraft: true,
            body: draft.body.trim(),
            changeSummary: 'First draft for legal review.',
            createdByAdminId: superAdmin.id,
          },
        },
      },
      include: { versions: true },
    });
    legalVersions.set(slug, doc.versions[0]!.id);
  }

  // ----- FAQs ---------------------------------------------------------------
  for (const [ci, category] of FAQ_SEED.entries()) {
    await prisma.faqCategory.create({
      data: {
        slug: category.slug,
        name: category.name,
        position: ci,
        faqs: { create: category.faqs.map((f, fi) => ({ ...f, position: fi, published: true })) },
      },
    });
  }

  // ----- Coupons ------------------------------------------------------------
  await prisma.coupon.create({
    data: {
      code: 'LAUNCH20',
      description: 'Launch offer — 20% off, capped at ₹3,000.',
      type: 'PERCENT',
      value: 20,
      maxDiscountPaise: 300_000,
      validFrom: daysFrom(NOW, -30),
      validUntil: daysFrom(NOW, 60),
      usageLimit: 200,
      showOnPricing: true,
      appliesToAllCourses: true,
      createdByAdminId: superAdmin.id,
    },
  });
  await prisma.coupon.create({
    data: {
      code: 'TEAM1000',
      description: 'Flat ₹1,000 off for team registrations; minimum order ₹10,000.',
      type: 'FLAT',
      value: 100_000,
      minOrderPaise: 1_000_000,
      validUntil: daysFrom(NOW, 120),
      createdByAdminId: superAdmin.id,
      courses: { create: { courseId: course.id } },
    },
  });
  await prisma.coupon.create({
    data: {
      code: 'FIRST10',
      description: '10% off the first purchase only.',
      type: 'PERCENT',
      value: 10,
      firstPurchaseOnly: true,
      appliesToAllCourses: true,
      createdByAdminId: superAdmin.id,
    },
  });
  await prisma.coupon.create({
    data: {
      code: 'EXPIRED15',
      description: 'Expired test coupon.',
      type: 'PERCENT',
      value: 15,
      validFrom: daysFrom(NOW, -90),
      validUntil: daysFrom(NOW, -1),
      appliesToAllCourses: true,
      createdByAdminId: superAdmin.id,
    },
  });
  await prisma.coupon.create({
    data: {
      code: 'STAFF100',
      description: 'Complimentary access (100%) — creates a ₹0 invoice.',
      type: 'PERCENT',
      value: 100,
      usageLimit: 5,
      active: false,
      appliesToAllCourses: true,
      createdByAdminId: superAdmin.id,
    },
  });

  // ----- Students, entitlements, progress -----------------------------------
  const users = new Map<string, { id: string; referralCode: string }>();
  let certificateCount = 0;

  for (const plan of STUDENTS) {
    const startedAt = daysFrom(NOW, -plan.startedDaysAgo);
    const user = await prisma.user.create({
      data: {
        email: plan.email,
        emailVerifiedAt: startedAt,
        passwordHash: studentHash,
        fullName: plan.fullName,
        nickname: plan.nickname ?? null,
        mobile: plan.mobile,
        stateCode: plan.stateCode,
        profession: plan.profession,
        referralCode: referralCode(),
        isTest: plan.isTest ?? false,
        leaderboardExcluded: plan.leaderboardExcluded ?? false,
        createdAt: startedAt,
        lastLoginAt: daysFrom(NOW, -1),
        consents: {
          create: [
            {
              purpose: 'TERMS',
              granted: true,
              documentVersionId: legalVersions.get('terms')!,
              createdAt: startedAt,
            },
            {
              purpose: 'PRIVACY',
              granted: true,
              documentVersionId: legalVersions.get('privacy')!,
              createdAt: startedAt,
            },
          ],
        },
      },
    });
    users.set(plan.email, { id: user.id, referralCode: user.referralCode });

    if (plan.access !== 'none') {
      const validFrom = startedAt;
      const validUntil =
        plan.access === 'expired'
          ? daysFrom(NOW, -35)
          : daysFrom(startedAt, DEMO_COURSE.validityDays);
      await prisma.entitlement.create({
        data: {
          userId: user.id,
          courseId: course.id,
          source: 'ADMIN_GRANT',
          grantedByAdminId: superAdmin.id,
          validFrom,
          validUntil,
          note: 'Seed data',
          createdAt: validFrom,
        },
      });
    }

    let cursor = minutesFrom(startedAt, 90);
    let lastCompletedAt: Date | null = null;
    const stepCount = plan.firstScores.length;
    for (let i = 0; i < stepCount; i++) {
      const sub = subChapters[i]!;
      const quiz = sub.quiz!;
      const duration = sub.video!.durationSec;
      const isLast = i === stepCount - 1;
      const stuckHere = isLast && plan.stuck !== undefined;

      const videoCompletedAt = minutesFrom(cursor, Math.ceil(duration / 60) + 5);
      const scores: number[] = [plan.firstScores[i]!];
      if (stuckHere) {
        while (scores.length < plan.stuck!) scores.push(1);
      } else if (scores[0]! < 2) {
        scores.push(rng() < 0.5 ? 2 : 3);
      }

      let attemptTime = minutesFrom(videoCompletedAt, 3);
      let passedAt: Date | null = null;
      for (const [ai, score] of scores.entries()) {
        const drawn = shuffle(quiz.questions).slice(0, 3);
        const completedAt = minutesFrom(attemptTime, 4);
        await prisma.quizAttempt.create({
          data: {
            userId: user.id,
            quizId: quiz.id,
            attemptNumber: ai + 1,
            isFirstAttempt: ai === 0,
            correctCount: score,
            passed: score >= 2,
            startedAt: attemptTime,
            completedAt,
            answers: {
              create: drawn.map((question, position) => {
                const correctOption = question.options.find((o) => o.isCorrect)!;
                const wrongOptions = question.options.filter((o) => !o.isCorrect);
                const answeredCorrectly = position < score;
                const selected = answeredCorrectly
                  ? correctOption
                  : wrongOptions[Math.floor(rng() * wrongOptions.length)]!;
                return {
                  questionId: question.id,
                  position: position + 1,
                  optionOrder: shuffle(question.options).map((o) => o.id),
                  selectedOptionId: selected.id,
                  isCorrect: answeredCorrectly,
                  answeredAt: minutesFrom(attemptTime, position + 1),
                };
              }),
            },
          },
        });
        if (score >= 2) passedAt = completedAt;
        attemptTime = minutesFrom(completedAt, 20);
      }

      await prisma.lessonProgress.create({
        data: {
          userId: user.id,
          subChapterId: sub.id,
          furthestPositionSec: duration,
          lastPositionSec: duration,
          watchedSegments: [[0, duration]],
          watchedSeconds: duration,
          elapsedSeconds: Math.round(duration * 1.04),
          videoCompletedAt,
          quizPassedAt: passedAt,
          completedAt: passedAt,
          consecutiveQuizFailures: stuckHere ? scores.length : 0,
          rewatchRequired: false,
          createdAt: cursor,
        },
      });
      await prisma.watchSession.create({
        data: {
          userId: user.id,
          subChapterId: sub.id,
          startedAt: cursor,
          lastHeartbeatAt: videoCompletedAt,
          endedAt: videoCompletedAt,
          secondsWatched: duration,
          maxRateSeen: 1.25,
        },
      });

      if (passedAt) lastCompletedAt = passedAt;
      cursor = daysFrom(cursor, 1.5);
    }

    // Everything complete and passed → certificate (SPEC §2.10).
    if (stepCount === subChapters.length && lastCompletedAt) {
      certificateCount += 1;
      await prisma.user.update({ where: { id: user.id }, data: { nameLockedAt: lastCompletedAt } });
      await prisma.certificate.create({
        data: {
          certificateNumber: `CFA-${lastCompletedAt.getUTCFullYear()}-${String(certificateCount).padStart(6, '0')}`,
          verificationId: randomBytes(12).toString('base64url'),
          userId: user.id,
          courseId: course.id,
          nameOnCertificate: plan.fullName,
          completedAt: lastCompletedAt,
          issuedAt: lastCompletedAt,
        },
      });
    }
  }
  if (certificateCount > 0) {
    await prisma.sequenceCounter.create({
      data: {
        series: 'CERT',
        period: String(NOW.getUTCFullYear()),
        nextNumber: certificateCount + 1,
      },
    });
  }

  // Arjun's stuck state: SPEC §2.6 failure counter (rewatch is forced at the configured N = 3).
  // Kept at 2 so the next failure can be tested.

  // ----- Referrals (rewards disabled — SPEC §2.11) ---------------------------
  const u = (email: string) => users.get(email)!;
  await prisma.referral.createMany({
    data: [
      {
        referrerId: u('aditi.rao@example.com').id,
        refereeId: u('rahul.mehta@example.com').id,
        codeUsed: u('aditi.rao@example.com').referralCode,
        status: 'SUBSCRIBED',
        subscribedAt: daysFrom(NOW, -30),
      },
      {
        referrerId: u('aditi.rao@example.com').id,
        refereeId: u('kavya.reddy@example.com').id,
        codeUsed: u('aditi.rao@example.com').referralCode,
        status: 'SUBSCRIBED',
        subscribedAt: daysFrom(NOW, -12),
      },
      {
        referrerId: u('sneha.iyer@example.com').id,
        refereeId: u('rohan.das@example.com').id,
        codeUsed: u('sneha.iyer@example.com').referralCode,
        status: 'REGISTERED',
      },
      {
        referrerId: u('imran.shaikh@example.com').id,
        refereeId: u('meera.joshi@example.com').id,
        codeUsed: u('imran.shaikh@example.com').referralCode,
        status: 'SUBSCRIBED',
        subscribedAt: daysFrom(NOW, -15),
        flagged: true,
        flagReasons: ['same_device_as_referrer'],
      },
    ],
  });
  await prisma.referralRewardRule.createMany({
    data: [
      {
        name: 'Referrer: 10% coupon after referee subscribes',
        enabled: false,
        rewardType: 'DISCOUNT_COUPON',
        recipient: 'REFERRER',
        config: { percentOff: 10, validDays: 90 },
      },
      {
        name: 'Referee: 30-day access extension',
        enabled: false,
        rewardType: 'ACCESS_EXTENSION',
        recipient: 'REFEREE',
        config: { extensionDays: 30 },
      },
    ],
  });

  // ----- Live classes -------------------------------------------------------
  const pastStart = daysFrom(NOW, -10);
  const pastClass = await prisma.liveClass.create({
    data: {
      courseId: course.id,
      hostAdminId: facultyAdmin.id,
      title: 'Live Q&A — Debugging async JavaScript',
      description:
        'Promise chains, unhandled rejections, and race conditions in useEffect data fetching.',
      scheduledStartAt: pastStart,
      scheduledDurationMin: 60,
      status: 'ENDED',
      roomName: `live-${randomBytes(6).toString('hex')}`,
      actualStartAt: minutesFrom(pastStart, 2),
      actualEndAt: minutesFrom(pastStart, 64),
      reminder24hSentAt: daysFrom(pastStart, -1),
      reminder15mSentAt: minutesFrom(pastStart, -15),
      peakConcurrentViewers: 6,
      uniqueViewers: 6,
    },
  });
  const attendees = [
    'aditi.rao@example.com',
    'rahul.mehta@example.com',
    'sneha.iyer@example.com',
    'imran.shaikh@example.com',
    'priya.nair@example.com',
    'vikram.singh@example.com',
  ];
  await prisma.liveAttendance.createMany({
    data: attendees.map((email, i) => ({
      liveClassId: pastClass.id,
      userId: u(email).id,
      joinedAt: minutesFrom(pastStart, 1 + i * 2),
      leftAt: minutesFrom(pastStart, 64 - i * 5),
    })),
  });
  const chat = [
    {
      by: 'faculty',
      at: 3,
      body: 'Good evening. Please post questions here; I will take them in order after the first segment.',
    },
    {
      by: 'aditi.rao@example.com',
      at: 18,
      body: 'Why does my await inside forEach not wait before the next line runs?',
    },
    {
      by: 'rahul.mehta@example.com',
      at: 21,
      body: 'Is Promise.allSettled better than Promise.all when one request may fail?',
    },
    { by: 'vikram.singh@example.com', at: 24, body: 'Link to the notes please' },
    { by: 'vikram.singh@example.com', at: 25, body: 'Link link link' },
    {
      by: 'faculty',
      at: 26,
      body: 'Notes are in the course PDFs for this sub-chapter. Please keep the chat to questions on the topic.',
    },
    {
      by: 'sneha.iyer@example.com',
      at: 40,
      body: 'Thank you. Could you cover cancelling a fetch with AbortController when the component unmounts?',
    },
  ];
  const messages = [];
  for (const m of chat) {
    messages.push(
      await prisma.chatMessage.create({
        data: {
          liveClassId: pastClass.id,
          userId: m.by === 'faculty' ? null : u(m.by).id,
          adminUserId: m.by === 'faculty' ? facultyAdmin.id : null,
          body: m.body,
          createdAt: minutesFrom(pastStart, m.at),
          pinnedAt: m.at === 3 ? minutesFrom(pastStart, 3) : null,
          pinnedByAdminId: m.at === 3 ? facultyAdmin.id : null,
          deletedAt: m.at === 25 ? minutesFrom(pastStart, 26) : null,
          deletedByAdminId: m.at === 25 ? facultyAdmin.id : null,
        },
      }),
    );
  }
  await prisma.chatMute.create({
    data: {
      userId: u('vikram.singh@example.com').id,
      scope: 'SESSION',
      liveClassId: pastClass.id,
      reason: 'Repeated off-topic messages',
      mutedByAdminId: facultyAdmin.id,
      createdAt: minutesFrom(pastStart, 26),
    },
  });
  await prisma.moderationAction.createMany({
    data: [
      {
        liveClassId: pastClass.id,
        adminUserId: facultyAdmin.id,
        type: 'PIN_MESSAGE',
        targetMessageId: messages[0]!.id,
        createdAt: minutesFrom(pastStart, 3),
      },
      {
        liveClassId: pastClass.id,
        adminUserId: facultyAdmin.id,
        type: 'DELETE_MESSAGE',
        targetMessageId: messages[4]!.id,
        targetUserId: u('vikram.singh@example.com').id,
        createdAt: minutesFrom(pastStart, 26),
      },
      {
        liveClassId: pastClass.id,
        adminUserId: facultyAdmin.id,
        type: 'MUTE',
        targetUserId: u('vikram.singh@example.com').id,
        details: { scope: 'SESSION' },
        createdAt: minutesFrom(pastStart, 26),
      },
    ],
  });

  const nextStart = daysFrom(NOW, 7);
  nextStart.setUTCHours(13, 30, 0, 0); // 19:00 IST
  await prisma.liveClass.create({
    data: {
      courseId: course.id,
      hostAdminId: facultyAdmin.id,
      title: 'Building a REST API with Express — live coding',
      description: 'Routes, validation and error handling, built live from an empty folder.',
      scheduledStartAt: nextStart,
      scheduledDurationMin: 75,
      roomName: `live-${randomBytes(6).toString('hex')}`,
    },
  });

  // ----- Announcement, enquiries -------------------------------------------
  await prisma.announcement.create({
    data: {
      courseId: course.id,
      title: 'Next live class: Building a REST API',
      body: `The next live class is on ${nextStart.toISOString().slice(0, 10)} at 7:00 pm IST. Add it to your calendar from the Live classes page.`,
      publishedAt: daysFrom(NOW, -1),
      createdByAdminId: superAdmin.id,
    },
  });

  await prisma.enquiry.create({
    data: {
      name: 'Karan Malhotra',
      email: 'karan.malhotra@example.com',
      phone: '+919811000001',
      profession: 'SOFTWARE_DEVELOPER',
      subject: 'Group registration for our team',
      consentGiven: true,
      sourcePage: '/contact',
      createdAt: daysFrom(NOW, -2),
      message:
        'We are a team of 12 developers. Is there a team rate, and can invoices be raised on the company GSTIN?',
      acknowledgedAt: daysFrom(NOW, -2),
    },
  });
  const replied = await prisma.enquiry.create({
    data: {
      name: 'Ananya Bose',
      email: 'ananya.bose@example.com',
      profession: 'CAREER_SWITCHER',
      subject: 'Live class recordings',
      message: 'If I miss a live class, is the recording available?',
      consentGiven: true,
      status: 'REPLIED',
      assignedToAdminId: superAdmin.id,
      sourcePage: '/faq',
      createdAt: daysFrom(NOW, -6),
      acknowledgedAt: daysFrom(NOW, -6),
    },
  });
  const emailLog = await prisma.emailLog.create({
    data: {
      to: 'ananya.bose@example.com',
      subject: 'Re: Live class recordings',
      status: 'SENT',
      provider: 'smtp',
      createdAt: daysFrom(NOW, -5),
      sentAt: daysFrom(NOW, -5),
    },
  });
  await prisma.enquiryReply.create({
    data: {
      enquiryId: replied.id,
      adminUserId: superAdmin.id,
      subject: 'Re: Live class recordings',
      emailLogId: emailLog.id,
      body: 'Yes. Recordings are added to the course after each live class, usually within two working days.',
      createdAt: daysFrom(NOW, -5),
    },
  });
  await prisma.enquiryNote.create({
    data: {
      enquiryId: replied.id,
      adminUserId: superAdmin.id,
      body: 'Common question — add to FAQ.',
      createdAt: daysFrom(NOW, -5),
    },
  });
  await prisma.enquiry.create({
    data: {
      name: 'Suresh Kumar',
      email: 'suresh.kumar@example.com',
      subject: 'Course start date',
      consentGiven: true,
      status: 'CLOSED',
      message: 'When does the next batch start?',
      sourcePage: '/',
      createdAt: daysFrom(NOW, -20),
      acknowledgedAt: daysFrom(NOW, -20),
    },
  });

  // ----- Orders and invoices (demo) ------------------------------------------
  // Three subscribers paid through Razorpay (simulated ids); their access is linked to the order.
  // Company details are still placeholders, so the invoices are specimens (as the API would issue).
  const firstTen = await prisma.coupon.findUniqueOrThrow({ where: { code: 'FIRST10' } });
  const demoOrders = [
    { email: 'aditi.rao@example.com', coupon: null },
    { email: 'rahul.mehta@example.com', coupon: firstTen },
    { email: 'sneha.iyer@example.com', coupon: null },
  ];
  const paidOrders = [];
  for (const demo of demoOrders) {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: demo.email } });
    const entitlement = await prisma.entitlement.findFirstOrThrow({ where: { userId: user.id } });
    paidOrders.push({ user, entitlement, coupon: demo.coupon });
  }
  paidOrders.sort((a, b) => a.entitlement.validFrom.getTime() - b.entitlement.validFrom.getTime());
  const counters = new Map<string, number>();
  const nextNumber = (series: string, period: string) => {
    const key = `${series}|${period}`;
    const n = (counters.get(key) ?? 0) + 1;
    counters.set(key, n);
    return n;
  };
  const seedSettings = await prisma.setting.findMany({
    where: { key: { in: ['gst.sacCode', 'gst.rateBps'] } },
  });
  const setting = (key: string) => seedSettings.find((s) => s.key === key)?.value;
  const day = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });

  for (const [i, { user, entitlement, coupon }] of paidOrders.entries()) {
    const paidAt = entitlement.validFrom;
    const price = computePrice({
      listPricePaise: course.pricePaise,
      priceIncludesGst: course.priceIncludesGst,
      gstRateBps: Number(setting('gst.rateBps') ?? 1800),
      taxMode: taxModeFor('27', user.stateCode),
      coupon: coupon
        ? { type: coupon.type, value: coupon.value, maxDiscountPaise: coupon.maxDiscountPaise }
        : null,
    });
    const year = istYear(paidAt);
    const fy = financialYear(paidAt);
    const order = await prisma.order.create({
      data: {
        reference: orderReference(year, nextNumber('ORDER', String(year))),
        userId: user.id,
        courseId: course.id,
        couponId: coupon?.id ?? null,
        status: 'PAID',
        listPricePaise: price.listPricePaise,
        priceIncludesGst: price.priceIncludesGst,
        discountPaise: price.discountPaise,
        taxablePaise: price.taxablePaise,
        gstRateBps: price.gstRateBps,
        taxMode: price.taxMode,
        cgstPaise: price.cgstPaise,
        sgstPaise: price.sgstPaise,
        igstPaise: price.igstPaise,
        totalPaise: price.totalPaise,
        placeOfSupplyStateCode: user.stateCode,
        razorpayOrderId: `order_seed_${i + 1}`,
        createdAt: paidAt,
        paidAt,
        payments: {
          create: {
            razorpayPaymentId: `pay_seed_${i + 1}`,
            status: 'CAPTURED',
            method: 'upi',
            amountPaise: price.totalPaise,
            capturedAt: paidAt,
            createdAt: paidAt,
          },
        },
      },
    });
    if (coupon) {
      await prisma.couponRedemption.create({
        data: {
          couponId: coupon.id,
          userId: user.id,
          orderId: order.id,
          discountPaise: price.discountPaise,
          createdAt: paidAt,
        },
      });
    }
    await prisma.entitlement.update({
      where: { id: entitlement.id },
      data: { source: 'PAYMENT', orderId: order.id, grantedByAdminId: null, note: null },
    });
    await prisma.invoice.create({
      data: {
        orderId: order.id,
        invoiceNumber: documentNumber('INVOICE', fy, nextNumber('INVOICE', fy)),
        financialYear: fy,
        issuedAt: paidAt,
        isSpecimen: true,
        supplierLegalName: '',
        supplierGstin: '',
        supplierAddress: '',
        supplierStateCode: '27',
        buyerName: user.fullName,
        buyerEmail: user.email,
        buyerStateCode: user.stateCode,
        sacCode: String(setting('gst.sacCode') ?? '999293'),
        description: `${course.title}. Online course access for ${course.validityDays} days (${day.format(entitlement.validFrom)} to ${day.format(entitlement.validUntil)}).`,
        listPricePaise: price.listPricePaise,
        discountPaise: price.discountPaise,
        taxablePaise: price.taxablePaise,
        gstRateBps: price.gstRateBps,
        cgstPaise: price.cgstPaise,
        sgstPaise: price.sgstPaise,
        igstPaise: price.igstPaise,
        totalPaise: price.totalPaise,
        emailedAt: paidAt,
      },
    });
  }
  // The API continues each series from here, so new invoices follow the demo ones.
  for (const [key, n] of counters) {
    const [series, period] = key.split('|') as [string, string];
    await prisma.sequenceCounter.create({ data: { series, period, nextNumber: n + 1 } });
  }

  // ----- Summary ------------------------------------------------------------
  const counts = {
    students: await prisma.user.count(),
    subChapters: subChapters.length,
    questions: await prisma.question.count(),
    quizAttempts: await prisma.quizAttempt.count(),
    coupons: await prisma.coupon.count(),
    paidOrders: await prisma.order.count({ where: { status: 'PAID' } }),
    legalDocuments: await prisma.legalDocument.count(),
  };
  console.info('Seed complete:', counts);
  console.info(`Admin login:   ${adminEmail} / (SEED_ADMIN_PASSWORD)`);
  console.info('Faculty login: faculty@codeforge.local / (SEED_ADMIN_PASSWORD)');
  console.info(
    'Students:      <name>@example.com / (SEED_STUDENT_PASSWORD), e.g. aditi.rao@example.com',
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
