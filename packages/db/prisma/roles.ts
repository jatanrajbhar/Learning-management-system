/**
 * The three system roles (SPEC §3: Super Admin, Faculty, Support), shared by the demo seed and
 * the production first-run setup (bootstrap.ts). More roles can be added in ADMIN (D11).
 */
export const SYSTEM_ROLES = [
  {
    name: 'Super Admin',
    description: 'Full access, including admin users and settings.',
    permissions: ['*'],
  },
  {
    name: 'Faculty',
    description: 'Course content, quizzes, live classes and moderation.',
    permissions: [
      'courses.read',
      'courses.write',
      'quizzes.write',
      'faculty.write',
      'live.host',
      'live.moderate',
      'students.read',
      'doubts.read',
      'doubts.write',
      'analytics.read',
    ],
  },
  {
    name: 'Support',
    description: 'Students, enquiries, payments (read) and chat moderation.',
    permissions: [
      'students.read',
      'students.write',
      'enquiries.read',
      'enquiries.write',
      'feedback.read',
      'feedback.write',
      'doubts.read',
      'doubts.write',
      'payments.read',
      'coupons.read',
      'live.moderate',
    ],
  },
] as const;
