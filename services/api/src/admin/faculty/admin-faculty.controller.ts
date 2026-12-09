import { randomUUID } from 'node:crypto';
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
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@codeforge/db';
import { facultyInputSchema, PHOTO_MAX_BYTES, reorderSchema } from '@codeforge/validation';
import type { Request } from 'express';
import type { z } from 'zod';
import { AdminAuthGuard, RequirePermissions } from '../../admin-auth/admin-auth.guard.js';
import { ApiError } from '../../common/api-error.js';
import { CurrentAdmin, type AdminAuth } from '../../common/request-context.js';
import { ZodPipe } from '../../common/zod.pipe.js';
import { PrismaService } from '../../database/prisma.service.js';
import { sniffFileType, StorageService } from '../../storage/storage.service.js';
import { AuditService } from '../audit.service.js';
import { uuidParam } from '../common/params.js';
import { FacultyWorkloadService } from './faculty-workload.service.js';

type FacultyData = z.output<typeof facultyInputSchema>;
type UploadedImage = { buffer: Buffer; size: number };

const CONTENT_TYPES = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;

/** Faculty profiles shown on the public site (SPEC §1 Faculty). */
@Controller('admin/faculty')
@UseGuards(AdminAuthGuard)
export class AdminFacultyController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly workload: FacultyWorkloadService,
  ) {}

  @Get()
  @RequirePermissions('courses.read')
  async list() {
    const faculty = await this.prisma.facultyProfile.findMany({
      orderBy: { position: 'asc' },
      include: { courses: { include: { course: { select: { id: true, title: true } } } } },
    });
    const workload = await this.workload.summaryFor(faculty.map((f) => f.id));
    return {
      faculty: faculty.map(({ courses, ...f }) => ({
        ...f,
        hasPhoto: Boolean(f.photoKey),
        courses: courses.map((c) => c.course),
        workload: workload.get(f.id) ?? {
          liveClassesHosted: 0,
          liveMinutesHosted: 0,
          lecturesPublished: 0,
          recordedMinutesPublished: 0,
        },
      })),
    };
  }

  /** Full workload breakdown for one faculty member (every live class and every lecture). */
  @Get(':id/workload')
  @RequirePermissions('courses.read')
  async workloadDetail(@Param('id', uuidParam) id: string) {
    await this.find(id);
    const detail = await this.workload.detail(id);
    if (!detail) throw new ApiError(404, 'not_found', 'That faculty profile was not found.');
    return detail;
  }

  @Post()
  @RequirePermissions('faculty.write')
  async create(
    @Body(new ZodPipe(facultyInputSchema)) body: FacultyData,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const last = await this.prisma.facultyProfile.aggregate({ _max: { position: true } });
    const faculty = await this.save(() =>
      this.prisma.facultyProfile.create({
        data: { ...body, position: (last._max.position ?? 0) + 1 },
      }),
    );
    await this.audit.record(auth, req, {
      action: 'faculty.create',
      entityType: 'FacultyProfile',
      entityId: faculty.id,
      after: faculty,
    });
    return faculty;
  }

  @Patch(':id')
  @RequirePermissions('faculty.write')
  async update(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(facultyInputSchema)) body: FacultyData,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.find(id);
    const after = await this.save(() =>
      this.prisma.facultyProfile.update({ where: { id }, data: body }),
    );
    await this.audit.record(auth, req, {
      action: 'faculty.update',
      entityType: 'FacultyProfile',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  @Put('order')
  @HttpCode(204)
  @RequirePermissions('faculty.write')
  async reorder(
    @Body(new ZodPipe(reorderSchema)) body: z.output<typeof reorderSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const existing = await this.prisma.facultyProfile.findMany({ select: { id: true } });
    if (existing.length !== body.ids.length || existing.some((f) => !body.ids.includes(f.id))) {
      throw ApiError.conflict(
        'stale_order',
        'The list has changed since you opened it. Reload and try again.',
      );
    }
    await this.prisma.$transaction(
      body.ids.map((id, i) =>
        this.prisma.facultyProfile.update({ where: { id }, data: { position: i + 1 } }),
      ),
    );
    await this.audit.record(auth, req, {
      action: 'faculty.reorder',
      entityType: 'FacultyProfile',
      after: body,
    });
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('faculty.write')
  async remove(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.find(id);
    await this.prisma.facultyProfile.delete({ where: { id } });
    if (before.photoKey) await this.storage.delete(before.photoKey);
    await this.audit.record(auth, req, {
      action: 'faculty.delete',
      entityType: 'FacultyProfile',
      entityId: id,
      before,
    });
  }

  /** A real photograph only (CLAUDE.md): JPEG, PNG or WebP up to 3 MB. */
  @Post(':id/photo')
  @RequirePermissions('faculty.write')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: PHOTO_MAX_BYTES + 1, files: 1 } }))
  async uploadPhoto(
    @Param('id', uuidParam) id: string,
    @UploadedFile() file: UploadedImage | undefined,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.find(id);
    if (!file)
      throw ApiError.badRequest('file_required', 'Choose a photograph.', {
        file: 'Choose a photograph.',
      });
    if (file.size > PHOTO_MAX_BYTES) {
      throw ApiError.badRequest('file_too_large', 'Photographs can be up to 3 MB.', {
        file: 'Photographs can be up to 3 MB.',
      });
    }
    const kind = sniffFileType(file.buffer);
    if (kind !== 'jpeg' && kind !== 'png' && kind !== 'webp') {
      throw ApiError.badRequest('not_an_image', 'Use a JPEG, PNG or WebP photograph.', {
        file: 'Use a JPEG, PNG or WebP photograph.',
      });
    }
    const key = `faculty/${id}/${randomUUID()}.${kind === 'jpeg' ? 'jpg' : kind}`;
    await this.storage.put(key, file.buffer, CONTENT_TYPES[kind]);
    const after = await this.prisma.facultyProfile.update({
      where: { id },
      data: { photoKey: key },
    });
    if (before.photoKey) await this.storage.delete(before.photoKey);
    await this.audit.record(auth, req, {
      action: 'faculty.photo',
      entityType: 'FacultyProfile',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  @Delete(':id/photo')
  @HttpCode(204)
  @RequirePermissions('faculty.write')
  async removePhoto(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.find(id);
    if (!before.photoKey) return;
    await this.prisma.facultyProfile.update({ where: { id }, data: { photoKey: null } });
    await this.storage.delete(before.photoKey);
    await this.audit.record(auth, req, {
      action: 'faculty.photo_remove',
      entityType: 'FacultyProfile',
      entityId: id,
      before,
    });
  }

  private async find(id: string) {
    const faculty = await this.prisma.facultyProfile.findUnique({ where: { id } });
    if (!faculty) throw new ApiError(404, 'not_found', 'That faculty profile was not found.');
    return faculty;
  }

  private async save<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw ApiError.conflict('slug_taken', 'Another profile already uses that web address.', {
          slug: 'Another profile already uses that web address.',
        });
      }
      throw error;
    }
  }
}
