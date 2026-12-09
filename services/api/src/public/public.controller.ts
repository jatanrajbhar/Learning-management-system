import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import {
  certificateLookupSchema,
  computePrice,
  couponValidateSchema,
  enquirySchema,
  type EnquiryData,
} from '@codeforge/validation';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { ApiError } from '../common/api-error.js';
import { clientInfo } from '../common/http.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CouponService } from '../commerce/coupon.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { RateLimitService } from '../security/rate-limit.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { StorageService } from '../storage/storage.service.js';
import { EnquiryService } from './enquiry.service.js';
import { PublicContentService } from './public-content.service.js';

/** Short shared caching for published content (the SITE also caches with ISR). */
const CACHE = 'public, max-age=60, s-maxage=300';

/** Unauthenticated endpoints used by the public SITE (SPEC §1). */
@Controller('public')
export class PublicController {
  constructor(
    private readonly content: PublicContentService,
    private readonly enquiries: EnquiryService,
    private readonly coupons: CouponService,
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly rateLimits: RateLimitService,
    private readonly storage: StorageService,
  ) {}

  @Get('courses')
  @Header('Cache-Control', CACHE)
  async courses() {
    return { courses: await this.content.listCourses() };
  }

  @Get('courses/:slug')
  @Header('Cache-Control', CACHE)
  course(@Param('slug') slug: string) {
    return this.content.getCourse(slug.slice(0, 120));
  }

  @Get('faculty')
  @Header('Cache-Control', CACHE)
  async faculty() {
    return { faculty: await this.content.listFaculty() };
  }

  /** Published faculty photograph, streamed from private storage. */
  @Get('faculty/:slug/photo')
  async facultyPhoto(@Param('slug') slug: string, @Res({ passthrough: true }) res: Response) {
    const faculty = await this.prisma.facultyProfile.findFirst({
      where: { slug: slug.slice(0, 80), published: true, photoKey: { not: null } },
    });
    if (!faculty?.photoKey) throw new ApiError(404, 'not_found', 'No photograph.');
    const file = await this.storage.get(faculty.photoKey);
    res.setHeader('Content-Type', file.contentType ?? 'image/jpeg');
    // The URL carries a version (?v=…), so the image can be cached for a long time.
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return new StreamableFile(file.body);
  }

  @Get('faqs')
  @Header('Cache-Control', CACHE)
  async faqs() {
    return { categories: await this.content.listFaqs() };
  }

  @Get('legal')
  @Header('Cache-Control', CACHE)
  async legal() {
    return { documents: await this.content.listLegal() };
  }

  @Get('legal/:slug')
  @Header('Cache-Control', CACHE)
  legalDocument(@Param('slug') slug: string) {
    return this.content.getLegal(slug.slice(0, 80));
  }

  @Get('site-info')
  @Header('Cache-Control', CACHE)
  siteInfo() {
    return this.content.siteInfo();
  }

  @Get('offers')
  @Header('Cache-Control', 'public, max-age=60')
  async offers() {
    return { offers: await this.content.listOffers() };
  }

  /**
   * Live coupon check on the pricing page. Per-student rules (first purchase only, once per
   * student) are checked again at checkout, where the student is known.
   */
  @Post('coupons/validate')
  @HttpCode(200)
  async validateCoupon(
    @Body(new ZodPipe(couponValidateSchema)) body: z.output<typeof couponValidateSchema>,
    @Req() req: Request,
  ) {
    await this.rateLimits.enforce(`rl:coupon:ip:${clientInfo(req).ip}`, 30, 10 * 60);
    const course = await this.prisma.course.findFirst({
      where: { slug: body.courseSlug, status: 'PUBLISHED' },
      select: { id: true, pricePaise: true, priceIncludesGst: true },
    });
    if (!course) throw new ApiError(404, 'not_found', 'That course was not found.');

    const found = await this.coupons.findByCode(body.code);
    if (!found)
      return { valid: false, reason: 'not_found', message: 'This coupon code is not valid.' };
    const check = this.coupons.check(found, course);
    if (!check.ok) return { valid: false, reason: check.reason, message: check.message };

    return {
      valid: true,
      code: found.coupon.code,
      description: found.coupon.description,
      conditions: {
        firstPurchaseOnly: found.coupon.firstPurchaseOnly,
        perUserLimit: found.coupon.perUserLimit,
      },
      price: computePrice({
        listPricePaise: course.pricePaise,
        priceIncludesGst: course.priceIncludesGst,
        gstRateBps: await this.settings.gstRateBps(),
        taxMode: 'INTER_STATE',
        coupon: found.record,
      }),
    };
  }

  /** "Ask a question" form → ADMIN enquiries inbox + acknowledgement email. */
  @Post('enquiries')
  @HttpCode(201)
  async createEnquiry(@Body(new ZodPipe(enquirySchema)) body: EnquiryData, @Req() req: Request) {
    return this.enquiries.create(body, clientInfo(req));
  }

  /** Verify a certificate by its number (CFA-2026-000123) or the id in its QR code. */
  @Get('certificates/:id')
  @Header('Cache-Control', 'no-store')
  async verifyCertificate(@Param('id') rawId: string, @Req() req: Request) {
    await this.rateLimits.enforce(`rl:verify-cert:ip:${clientInfo(req).ip}`, 30, 10 * 60);
    const parsed = certificateLookupSchema.safeParse(rawId);
    if (!parsed.success) {
      throw ApiError.badRequest('invalid_certificate_id', parsed.error.issues[0]!.message);
    }
    const id = parsed.data;
    const certificate = await this.prisma.certificate.findFirst({
      where: id.startsWith('CFA-') ? { certificateNumber: id } : { verificationId: id },
      include: { course: { select: { title: true } } },
    });
    if (!certificate) {
      throw new ApiError(
        404,
        'certificate_not_found',
        'No certificate matches that number. Check it against the certificate and try again.',
      );
    }
    if (certificate.revokedAt) {
      return {
        status: 'revoked' as const,
        certificateNumber: certificate.certificateNumber,
        revokedAt: certificate.revokedAt.toISOString(),
      };
    }
    return {
      status: 'valid' as const,
      certificateNumber: certificate.certificateNumber,
      holderName: certificate.nameOnCertificate,
      courseTitle: certificate.course.title,
      completedAt: certificate.completedAt.toISOString(),
      issuedAt: certificate.issuedAt.toISOString(),
    };
  }
}
