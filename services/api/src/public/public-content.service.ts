import { Injectable } from '@nestjs/common';
import { computePrice, QUIZ } from '@codeforge/validation';
import { ApiError } from '../common/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';

/** Only what the public site needs: titles, prices and published text. No video, quiz or user data. */
const courseInclude = {
  faculty: { orderBy: { position: 'asc' }, include: { faculty: true } },
  chapters: {
    where: { status: 'PUBLISHED' },
    orderBy: { position: 'asc' },
    include: {
      subChapters: {
        where: { status: 'PUBLISHED' },
        orderBy: { position: 'asc' },
        select: {
          position: true,
          title: true,
          isRequired: true,
          video: { select: { durationSec: true } },
        },
      },
    },
  },
} as const;

@Injectable()
export class PublicContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async listCourses() {
    const courses = await this.prisma.course.findMany({
      where: { status: 'PUBLISHED' },
      orderBy: [{ position: 'asc' }, { publishedAt: 'asc' }],
      include: courseInclude,
    });
    const gstRateBps = await this.settings.gstRateBps();
    return Promise.all(courses.map((c) => this.toPublicCourse(c, gstRateBps)));
  }

  async getCourse(slug: string) {
    const course = await this.prisma.course.findFirst({
      where: { slug, status: 'PUBLISHED' },
      include: courseInclude,
    });
    if (!course) throw new ApiError(404, 'not_found', 'That course was not found.');
    return this.toPublicCourse(course, await this.settings.gstRateBps());
  }

  async listFaculty() {
    const faculty = await this.prisma.facultyProfile.findMany({
      where: { published: true },
      orderBy: { position: 'asc' },
      include: {
        courses: { include: { course: { select: { slug: true, title: true, status: true } } } },
      },
    });
    return faculty.map((f) => ({
      slug: f.slug,
      name: f.name,
      designation: f.designation,
      bio: f.bio,
      photoUrl: facultyPhotoUrl(f),
      courses: f.courses
        .filter((c) => c.course.status === 'PUBLISHED')
        .map((c) => ({ slug: c.course.slug, title: c.course.title })),
    }));
  }

  async listFaqs() {
    const categories = await this.prisma.faqCategory.findMany({
      orderBy: { position: 'asc' },
      include: { faqs: { where: { published: true }, orderBy: { position: 'asc' } } },
    });
    return categories
      .filter((c) => c.faqs.length > 0)
      .map((c) => ({
        slug: c.slug,
        name: c.name,
        faqs: c.faqs.map((f) => ({ id: f.id, question: f.question, answer: f.answer })),
      }));
  }

  async listLegal() {
    const docs = await this.prisma.legalDocument.findMany({
      orderBy: { position: 'asc' },
      include: { versions: { orderBy: { version: 'desc' } } },
    });
    return docs
      .map((d) => ({ doc: d, version: this.currentVersion(d.versions) }))
      .filter((x) => x.version)
      .map(({ doc, version }) => ({
        slug: doc.slug,
        title: doc.title,
        summary: doc.summary,
        isDraft: version!.isDraft,
        updatedAt: (version!.publishedAt ?? version!.createdAt).toISOString(),
      }));
  }

  async getLegal(slug: string) {
    const doc = await this.prisma.legalDocument.findUnique({
      where: { slug },
      include: { versions: { orderBy: { version: 'desc' } } },
    });
    const version = doc ? this.currentVersion(doc.versions) : null;
    if (!doc || !version) throw new ApiError(404, 'not_found', 'That page was not found.');
    return {
      slug: doc.slug,
      title: doc.title,
      summary: doc.summary,
      version: version.version,
      body: version.body,
      isDraft: version.isDraft,
      effectiveFrom: version.effectiveFrom?.toISOString() ?? null,
      updatedAt: (version.publishedAt ?? version.createdAt).toISOString(),
    };
  }

  async siteInfo() {
    const [legalName, gstin, address, isPlaceholder, grievanceOfficer] = await Promise.all([
      this.settings.get<string>('company.legalName', ''),
      this.settings.get<string>('company.gstin', ''),
      this.settings.get<string>('company.address', ''),
      this.settings.get<boolean>('company.isPlaceholder', true),
      this.settings.get<{ name: string; email: string; phone: string }>(
        'company.grievanceOfficer',
        {
          name: '',
          email: '',
          phone: '',
        },
      ),
    ]);
    return {
      legalName,
      gstin,
      address,
      isPlaceholder,
      grievanceOfficer,
      supportEmail: 'support@webwrightacademy.com',
    };
  }

  /** Offers flagged "show on pricing page" that are active and in date (SPEC §1 Pricing). */
  async listOffers(now = new Date()) {
    const coupons = await this.prisma.coupon.findMany({
      where: {
        active: true,
        showOnPricing: true,
        OR: [{ validFrom: null }, { validFrom: { lte: now } }],
        AND: [{ OR: [{ validUntil: null }, { validUntil: { gte: now } }] }],
      },
      orderBy: { createdAt: 'asc' },
      include: { _count: { select: { redemptions: true } } },
    });
    return coupons
      .filter((c) => c.usageLimit === null || c._count.redemptions < c.usageLimit)
      .map((c) => ({
        code: c.code,
        description: c.description,
        type: c.type,
        value: c.value,
        maxDiscountPaise: c.maxDiscountPaise,
        validUntil: c.validUntil?.toISOString() ?? null,
      }));
  }

  // -------------------------------------------------------------------------

  /** The latest published version, or — before anything is published — the latest draft. */
  private currentVersion<T extends { publishedAt: Date | null }>(versions: T[]): T | undefined {
    return versions.find((v) => v.publishedAt) ?? versions[0];
  }

  private async toPublicCourse(
    course: Awaited<ReturnType<typeof this.loadCourseShape>>,
    gstRateBps: number,
  ) {
    const planned = await this.prisma.contentBlock.findUnique({
      where: { key: `course:${course.slug}:planned-chapters` },
    });
    const subChapters = course.chapters.flatMap((c) => c.subChapters);
    const recordedSeconds = subChapters.reduce((sum, s) => sum + (s.video?.durationSec ?? 0), 0);
    return {
      slug: course.slug,
      title: course.title,
      subtitle: course.subtitle,
      description: course.description,
      validityDays: course.validityDays,
      price: computePrice({
        listPricePaise: course.pricePaise,
        priceIncludesGst: course.priceIncludesGst,
        gstRateBps,
        taxMode: 'INTER_STATE',
      }),
      stats: {
        chapters: course.chapters.length,
        subChapters: subChapters.length,
        recordedMinutes: Math.round(recordedSeconds / 60),
        questionsPerTest: QUIZ.QUESTIONS_PER_ATTEMPT,
        questionPool: QUIZ.POOL_SIZE,
        passMark: QUIZ.PASS_MARK,
      },
      faculty: course.faculty
        .filter((cf) => cf.faculty.published)
        .map((cf) => ({
          slug: cf.faculty.slug,
          name: cf.faculty.name,
          designation: cf.faculty.designation,
          photoUrl: facultyPhotoUrl(cf.faculty),
        })),
      chapters: course.chapters.map((c) => ({
        position: c.position,
        title: c.title,
        summary: c.summary,
        subChapters: c.subChapters.map((s) => ({
          position: s.position,
          title: s.title,
          durationSec: s.video?.durationSec ?? null,
        })),
      })),
      plannedChapters: Array.isArray(planned?.data) ? (planned.data as string[]) : [],
    };
  }

  /** Type helper only: the shape returned by queries using courseInclude. */
  private loadCourseShape() {
    return this.prisma.course.findFirstOrThrow({ include: courseInclude });
  }
}

/** Real photographs only; null until one is uploaded in ADMIN. Served via the SITE /api proxy. */
function facultyPhotoUrl(f: {
  slug: string;
  photoKey: string | null;
  updatedAt: Date;
}): string | null {
  return f.photoKey ? `/api/public/faculty/${f.slug}/photo?v=${f.updatedAt.getTime()}` : null;
}
