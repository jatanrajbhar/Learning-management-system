/**
 * First-run setup for a new (production) database. Safe to run again: it only adds what is
 * missing and never changes or deletes existing data.
 *
 *   - the three system roles (Super Admin, Faculty, Support)
 *   - the first Super Admin, who enrols two-factor at first sign-in
 *   - default settings, with company details marked as placeholders to fill in under Settings
 *   - the legal pages as unpublished first drafts, for legal review and publishing in ADMIN
 *
 * Run inside the migrate container (README → Deployment):
 *   BOOTSTRAP_ADMIN_EMAIL=… BOOTSTRAP_ADMIN_NAME=… BOOTSTRAP_ADMIN_PASSWORD=… pnpm db:bootstrap
 */
import { argon2id, hash } from 'argon2';
import { config } from 'dotenv';
import { SETTING_DEFAULTS } from '@codeforge/validation';
import { createPrismaClient, type Prisma } from '../src/index.js';
import { LEGAL_DRAFTS } from './legal-drafts.js';
import { SYSTEM_ROLES } from './roles.js';
import { LEGAL_DOCUMENTS } from './seed-data.js';

config({ path: '.env', quiet: true });

const env = (name: string) => process.env[name]?.trim() ?? '';
const DATABASE_URL = env('DATABASE_URL');
const email = env('BOOTSTRAP_ADMIN_EMAIL').toLowerCase();
const fullName = env('BOOTSTRAP_ADMIN_NAME');
const password = process.env.BOOTSTRAP_ADMIN_PASSWORD ?? '';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
if (!DATABASE_URL) fail('DATABASE_URL is not set.');

// Hosted databases (Supabase): verify the server against this authority. \n may stand for newlines.
const caCert = process.env.DATABASE_CA_CERT?.trim().replace(/\\n/g, '\n') || undefined;
const prisma = createPrismaClient({ connectionString: DATABASE_URL, caCert });

async function main() {
  // Roles
  for (const r of SYSTEM_ROLES) {
    const exists = await prisma.role.findUnique({ where: { name: r.name } });
    if (!exists) {
      await prisma.role.create({ data: { ...r, permissions: [...r.permissions], isSystem: true } });
      console.info(`Role created: ${r.name}`);
    }
  }
  const superRole = await prisma.role.findUniqueOrThrow({ where: { name: 'Super Admin' } });

  // First Super Admin, only if there is none yet.
  let admin = await prisma.adminUser.findFirst({ where: { roleId: superRole.id } });
  if (admin) {
    console.info(`A Super Admin already exists (${admin.email}); none created.`);
  } else {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
      fail("Set BOOTSTRAP_ADMIN_EMAIL to the first administrator's email address.");
    if (fullName.length < 2)
      fail("Set BOOTSTRAP_ADMIN_NAME to the first administrator's full name.");
    if (password.length < 12)
      fail('Set BOOTSTRAP_ADMIN_PASSWORD to a password of at least 12 characters.');
    admin = await prisma.adminUser.create({
      data: {
        email,
        fullName,
        roleId: superRole.id,
        passwordHash: await hash(password, {
          type: argon2id,
          memoryCost: 19_456,
          timeCost: 2,
          parallelism: 1,
        }),
      },
    });
    console.info(`Super Admin created: ${email}. Two-factor is set up at the first sign-in.`);
  }

  // Settings: defaults, with the company details clearly marked as placeholders.
  const settings: Record<string, Prisma.InputJsonValue> = {
    ...SETTING_DEFAULTS,
    'company.legalName': '[Legal entity name] (placeholder)',
    'company.gstin': '[GSTIN] (placeholder)',
    'company.address': '[Registered address] (placeholder)',
    'company.stateCode': '27',
    'company.isPlaceholder': true,
    'company.grievanceOfficer': { name: '[Name]', email: '', phone: '' },
    'certificate.signatoryName': '[Signatory name]',
    'certificate.signatoryTitle': '[Director]',
    'certificate.signatureKey': '',
    'certificate.sealKey': '',
    'security.adminIpAllowList': [],
  };
  const existing = new Set(
    (await prisma.setting.findMany({ select: { key: true } })).map((s) => s.key),
  );
  const missing = Object.entries(settings).filter(([key]) => !existing.has(key));
  if (missing.length) {
    await prisma.setting.createMany({
      data: missing.map(([key, value]) => ({ key, value, updatedByAdminId: admin.id })),
    });
    console.info(
      `Settings added: ${missing.length}. Fill in the company and GST details in ADMIN → Settings.`,
    );
  }

  // Legal pages as unpublished drafts.
  for (const [index, slug] of LEGAL_DOCUMENTS.entries()) {
    if (await prisma.legalDocument.findUnique({ where: { slug } })) continue;
    const draft = LEGAL_DRAFTS[slug]!;
    await prisma.legalDocument.create({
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
            createdByAdminId: admin.id,
          },
        },
      },
    });
    console.info(`Legal draft added: ${draft.title}`);
  }
  console.info('Bootstrap complete.');
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
