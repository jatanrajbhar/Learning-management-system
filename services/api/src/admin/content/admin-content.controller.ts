import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Prisma } from '@codeforge/db';
import {
  faqCategoryInputSchema,
  faqInputSchema,
  legalDocumentMetaSchema,
  legalPublishSchema,
  legalVersionBodySchema,
  reorderSchema,
} from '@codeforge/validation';
import type { Request } from 'express';
import type { z } from 'zod';
import { AdminAuthGuard, RequirePermissions } from '../../admin-auth/admin-auth.guard.js';
import { ApiError } from '../../common/api-error.js';
import { CurrentAdmin, type AdminAuth } from '../../common/request-context.js';
import { ZodPipe } from '../../common/zod.pipe.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit.service.js';
import { uuidParam } from '../common/params.js';

const notFound = (what: string) => new ApiError(404, 'not_found', `That ${what} was not found.`);

function slugConflict(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    throw ApiError.conflict('slug_taken', 'That web address is already used.', {
      slug: 'That web address is already used.',
    });
  }
  throw error;
}

/** FAQ and legal-page CMS (SPEC §3 Content CMS). */
@Controller('admin')
@UseGuards(AdminAuthGuard)
export class AdminContentController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // =========================================================================
  // FAQ
  // =========================================================================

  @Get('faq')
  @RequirePermissions('content.write')
  async faq() {
    const categories = await this.prisma.faqCategory.findMany({
      orderBy: { position: 'asc' },
      include: { faqs: { orderBy: { position: 'asc' } } },
    });
    return { categories };
  }

  @Post('faq/categories')
  @RequirePermissions('content.write')
  async createCategory(
    @Body(new ZodPipe(faqCategoryInputSchema)) body: z.output<typeof faqCategoryInputSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const last = await this.prisma.faqCategory.aggregate({ _max: { position: true } });
    const category = await this.prisma.faqCategory
      .create({ data: { ...body, position: (last._max.position ?? 0) + 1 } })
      .catch(slugConflict);
    await this.audit.record(auth, req, {
      action: 'faq_category.create',
      entityType: 'FaqCategory',
      entityId: category.id,
      after: category,
    });
    return category;
  }

  @Patch('faq/categories/:id')
  @RequirePermissions('content.write')
  async updateCategory(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(faqCategoryInputSchema)) body: z.output<typeof faqCategoryInputSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.prisma.faqCategory.findUnique({ where: { id } });
    if (!before) throw notFound('category');
    const after = await this.prisma.faqCategory
      .update({ where: { id }, data: body })
      .catch(slugConflict);
    await this.audit.record(auth, req, {
      action: 'faq_category.update',
      entityType: 'FaqCategory',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  @Delete('faq/categories/:id')
  @HttpCode(204)
  @RequirePermissions('content.write')
  async deleteCategory(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.prisma.faqCategory.findUnique({
      where: { id },
      include: { _count: { select: { faqs: true } } },
    });
    if (!before) throw notFound('category');
    if (before._count.faqs)
      throw ApiError.conflict('category_not_empty', 'Move or delete its questions first.');
    await this.prisma.faqCategory.delete({ where: { id } });
    await this.audit.record(auth, req, {
      action: 'faq_category.delete',
      entityType: 'FaqCategory',
      entityId: id,
      before,
    });
  }

  @Put('faq/categories/order')
  @HttpCode(204)
  @RequirePermissions('content.write')
  async reorderCategories(
    @Body(new ZodPipe(reorderSchema)) body: z.output<typeof reorderSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const existing = await this.prisma.faqCategory.findMany({ select: { id: true } });
    this.assertSameSet(
      existing.map((c) => c.id),
      body.ids,
    );
    await this.prisma.$transaction(
      body.ids.map((id, i) =>
        this.prisma.faqCategory.update({ where: { id }, data: { position: i + 1 } }),
      ),
    );
    await this.audit.record(auth, req, {
      action: 'faq_category.reorder',
      entityType: 'FaqCategory',
      after: body,
    });
  }

  @Post('faq/questions')
  @RequirePermissions('content.write')
  async createFaq(
    @Body(new ZodPipe(faqInputSchema)) body: z.output<typeof faqInputSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    if (!(await this.prisma.faqCategory.count({ where: { id: body.categoryId } })))
      throw notFound('category');
    const last = await this.prisma.faq.aggregate({
      where: { categoryId: body.categoryId },
      _max: { position: true },
    });
    const faq = await this.prisma.faq.create({
      data: { ...body, position: (last._max.position ?? 0) + 1 },
    });
    await this.audit.record(auth, req, {
      action: 'faq.create',
      entityType: 'Faq',
      entityId: faq.id,
      after: faq,
    });
    return faq;
  }

  @Patch('faq/questions/:id')
  @RequirePermissions('content.write')
  async updateFaq(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(faqInputSchema)) body: z.output<typeof faqInputSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.prisma.faq.findUnique({ where: { id } });
    if (!before) throw notFound('question');
    let position = before.position;
    if (body.categoryId !== before.categoryId) {
      const last = await this.prisma.faq.aggregate({
        where: { categoryId: body.categoryId },
        _max: { position: true },
      });
      position = (last._max.position ?? 0) + 1;
    }
    const after = await this.prisma.faq.update({ where: { id }, data: { ...body, position } });
    await this.audit.record(auth, req, {
      action: 'faq.update',
      entityType: 'Faq',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  @Delete('faq/questions/:id')
  @HttpCode(204)
  @RequirePermissions('content.write')
  async deleteFaq(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.prisma.faq.findUnique({ where: { id } });
    if (!before) throw notFound('question');
    await this.prisma.faq.delete({ where: { id } });
    await this.audit.record(auth, req, {
      action: 'faq.delete',
      entityType: 'Faq',
      entityId: id,
      before,
    });
  }

  @Put('faq/categories/:id/order')
  @HttpCode(204)
  @RequirePermissions('content.write')
  async reorderFaqs(
    @Param('id', uuidParam) categoryId: string,
    @Body(new ZodPipe(reorderSchema)) body: z.output<typeof reorderSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const existing = await this.prisma.faq.findMany({
      where: { categoryId },
      select: { id: true },
    });
    this.assertSameSet(
      existing.map((f) => f.id),
      body.ids,
    );
    await this.prisma.$transaction(
      body.ids.map((id, i) => this.prisma.faq.update({ where: { id }, data: { position: i + 1 } })),
    );
    await this.audit.record(auth, req, {
      action: 'faq.reorder',
      entityType: 'FaqCategory',
      entityId: categoryId,
      after: body,
    });
  }

  // =========================================================================
  // Legal pages: versioned. Published versions are never edited; a new
  // version is drafted and published in its place.
  // =========================================================================

  @Get('legal')
  @RequirePermissions('content.write')
  async legal() {
    const docs = await this.prisma.legalDocument.findMany({
      orderBy: { position: 'asc' },
      include: {
        versions: {
          orderBy: { version: 'desc' },
          select: { id: true, version: true, isDraft: true, publishedAt: true, createdAt: true },
        },
      },
    });
    return {
      documents: docs.map(({ versions, ...d }) => {
        const published = versions.find((v) => v.publishedAt);
        const latest = versions[0];
        return {
          ...d,
          versionCount: versions.length,
          published: published ?? null,
          pendingDraft: latest && !latest.publishedAt ? latest : null,
          showsDraftNotice: (published ?? latest)?.isDraft ?? true,
        };
      }),
    };
  }

  @Get('legal/:slug')
  @RequirePermissions('content.write')
  async legalDocument(@Param('slug') slug: string) {
    const doc = await this.prisma.legalDocument.findUnique({
      where: { slug: slug.slice(0, 80) },
      include: {
        versions: {
          orderBy: { version: 'desc' },
          include: { createdBy: { select: { fullName: true } } },
        },
      },
    });
    if (!doc) throw notFound('document');
    return doc;
  }

  @Patch('legal/:slug')
  @RequirePermissions('content.write')
  async updateLegalMeta(
    @Param('slug') slug: string,
    @Body(new ZodPipe(legalDocumentMetaSchema)) body: z.output<typeof legalDocumentMetaSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.prisma.legalDocument.findUnique({
      where: { slug: slug.slice(0, 80) },
    });
    if (!before) throw notFound('document');
    const after = await this.prisma.legalDocument.update({
      where: { id: before.id },
      data: { title: body.title, summary: body.summary ?? null },
    });
    await this.audit.record(auth, req, {
      action: 'legal.update_meta',
      entityType: 'LegalDocument',
      entityId: before.id,
      before,
      after,
    });
    return after;
  }

  /** Start a new draft version (copied from the latest version when no text is given). */
  @Post('legal/:slug/versions')
  @RequirePermissions('content.write')
  async createVersion(
    @Param('slug') slug: string,
    @Body(new ZodPipe(legalVersionBodySchema.partial()))
    body: Partial<z.output<typeof legalVersionBodySchema>>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const doc = await this.prisma.legalDocument.findUnique({
      where: { slug: slug.slice(0, 80) },
      include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
    });
    if (!doc) throw notFound('document');
    const latest = doc.versions[0];
    if (latest && !latest.publishedAt) {
      throw ApiError.conflict(
        'draft_exists',
        `Version ${latest.version} is still a draft. Edit or publish it first.`,
      );
    }
    const version = await this.prisma.legalDocumentVersion.create({
      data: {
        documentId: doc.id,
        version: (latest?.version ?? 0) + 1,
        body: body.body ?? latest?.body ?? '',
        changeSummary: body.changeSummary ?? null,
        isDraft: true,
        createdByAdminId: auth.admin.id,
      },
    });
    await this.audit.record(auth, req, {
      action: 'legal.version_create',
      entityType: 'LegalDocumentVersion',
      entityId: version.id,
      after: { slug, version: version.version },
    });
    return version;
  }

  @Patch('legal/versions/:id')
  @RequirePermissions('content.write')
  async updateVersion(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(legalVersionBodySchema)) body: z.output<typeof legalVersionBodySchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.prisma.legalDocumentVersion.findUnique({ where: { id } });
    if (!before) throw notFound('version');
    if (before.publishedAt) {
      throw ApiError.conflict(
        'version_published',
        'Published versions cannot be changed. Start a new version instead.',
      );
    }
    const after = await this.prisma.legalDocumentVersion.update({
      where: { id },
      data: { body: body.body, changeSummary: body.changeSummary ?? null },
    });
    await this.audit.record(auth, req, {
      action: 'legal.version_update',
      entityType: 'LegalDocumentVersion',
      entityId: id,
      before: { length: before.body.length, changeSummary: before.changeSummary },
      after: { length: after.body.length, changeSummary: after.changeSummary },
    });
    return after;
  }

  /** Publishing replaces what visitors see. "Reviewed by legal counsel" removes the DRAFT notice. */
  @Post('legal/versions/:id/publish')
  @HttpCode(200)
  @RequirePermissions('legal.publish')
  async publishVersion(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(legalPublishSchema)) body: z.output<typeof legalPublishSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.prisma.legalDocumentVersion.findUnique({ where: { id } });
    if (!before) throw notFound('version');
    if (before.publishedAt)
      throw ApiError.conflict('version_published', 'This version is already published.');
    const newer = await this.prisma.legalDocumentVersion.count({
      where: {
        documentId: before.documentId,
        version: { gt: before.version },
        publishedAt: { not: null },
      },
    });
    if (newer) throw ApiError.conflict('newer_published', 'A newer version is already published.');
    const after = await this.prisma.legalDocumentVersion.update({
      where: { id },
      data: {
        publishedAt: new Date(),
        isDraft: !body.reviewedByCounsel,
        effectiveFrom: body.effectiveFrom ?? new Date(),
      },
    });
    await this.audit.record(auth, req, {
      action: 'legal.publish',
      entityType: 'LegalDocumentVersion',
      entityId: id,
      before: { publishedAt: null },
      after: { version: after.version, isDraft: after.isDraft, effectiveFrom: after.effectiveFrom },
    });
    return after;
  }

  @Delete('legal/versions/:id')
  @HttpCode(204)
  @RequirePermissions('content.write')
  async deleteVersion(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.prisma.legalDocumentVersion.findUnique({
      where: { id },
      include: { _count: { select: { consents: true } } },
    });
    if (!before) throw notFound('version');
    if (before.publishedAt || before._count.consents) {
      throw ApiError.conflict(
        'version_in_use',
        'Published versions, and versions students have agreed to, are kept as records.',
      );
    }
    const siblings = await this.prisma.legalDocumentVersion.count({
      where: { documentId: before.documentId },
    });
    if (siblings <= 1)
      throw ApiError.conflict('only_version', 'A document needs at least one version.');
    await this.prisma.legalDocumentVersion.delete({ where: { id } });
    await this.audit.record(auth, req, {
      action: 'legal.version_delete',
      entityType: 'LegalDocumentVersion',
      entityId: id,
      before: { version: before.version },
    });
  }

  private assertSameSet(existing: string[], proposed: string[]) {
    const set = new Set(proposed);
    if (
      existing.length !== proposed.length ||
      set.size !== proposed.length ||
      existing.some((id) => !set.has(id))
    ) {
      throw ApiError.conflict(
        'stale_order',
        'The list has changed since you opened it. Reload and try again.',
      );
    }
  }
}
