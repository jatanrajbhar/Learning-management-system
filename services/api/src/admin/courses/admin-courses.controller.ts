import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  chapterInputSchema,
  contentStatusSchema,
  courseInputSchema,
  courseStatusSchema,
  moveSubChapterSchema,
  quizSaveSchema,
  RESOURCE_MAX_BYTES,
  reorderSchema,
  resourceTitleSchema,
  subChapterInputSchema,
  videoLinkSchema,
} from '@codeforge/validation';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AdminAuthGuard, RequirePermissions } from '../../admin-auth/admin-auth.guard.js';
import { ApiError } from '../../common/api-error.js';
import { CurrentAdmin, type AdminAuth } from '../../common/request-context.js';
import { ZodPipe } from '../../common/zod.pipe.js';
import { AuditService } from '../audit.service.js';
import { AdminCoursesService } from './admin-courses.service.js';

const uuid = new ParseUUIDPipe({
  exceptionFactory: () => new ApiError(404, 'not_found', 'Not found.'),
});
const quizStatusSchema = z.object({ status: contentStatusSchema });

type UploadedPdf = { buffer: Buffer; size: number; originalname: string };

@Controller('admin')
@UseGuards(AdminAuthGuard)
export class AdminCoursesController {
  constructor(
    private readonly courses: AdminCoursesService,
    private readonly audit: AuditService,
  ) {}

  // ----- Courses -----

  @Get('courses')
  @RequirePermissions('courses.read')
  async list() {
    return { courses: await this.courses.list() };
  }

  @Post('courses')
  @RequirePermissions('courses.write')
  async create(
    @Body(new ZodPipe(courseInputSchema)) body: z.output<typeof courseInputSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const course = await this.courses.create(body);
    await this.audit.record(auth, req, {
      action: 'course.create',
      entityType: 'Course',
      entityId: course.id,
      after: course,
    });
    return course;
  }

  @Get('courses/:id')
  @RequirePermissions('courses.read')
  get(@Param('id', uuid) id: string) {
    return this.courses.get(id);
  }

  @Patch('courses/:id')
  @RequirePermissions('courses.write')
  async update(
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(courseInputSchema)) body: z.output<typeof courseInputSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const { before, after } = await this.courses.update(id, body);
    await this.audit.record(auth, req, {
      action: 'course.update',
      entityType: 'Course',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  @Post('courses/:id/status')
  @HttpCode(200)
  @RequirePermissions('courses.write')
  async setStatus(
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(courseStatusSchema)) body: z.output<typeof courseStatusSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const { before, after } = await this.courses.setStatus(id, body.status);
    await this.audit.record(auth, req, {
      action: `course.${body.status.toLowerCase()}`,
      entityType: 'Course',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  @Delete('courses/:id')
  @HttpCode(204)
  @RequirePermissions('courses.write')
  async remove(
    @Param('id', uuid) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const course = await this.courses.remove(id);
    await this.audit.record(auth, req, {
      action: 'course.delete',
      entityType: 'Course',
      entityId: id,
      before: course,
    });
  }

  // ----- Chapters -----

  @Post('courses/:id/chapters')
  @RequirePermissions('courses.write')
  async createChapter(
    @Param('id', uuid) courseId: string,
    @Body(new ZodPipe(chapterInputSchema)) body: z.output<typeof chapterInputSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const chapter = await this.courses.createChapter(courseId, body);
    await this.audit.record(auth, req, {
      action: 'chapter.create',
      entityType: 'Chapter',
      entityId: chapter.id,
      after: chapter,
    });
    return chapter;
  }

  @Put('courses/:id/chapters/order')
  @HttpCode(204)
  @RequirePermissions('courses.write')
  async reorderChapters(
    @Param('id', uuid) courseId: string,
    @Body(new ZodPipe(reorderSchema)) body: z.output<typeof reorderSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    await this.courses.reorderChapters(courseId, body.ids);
    await this.audit.record(auth, req, {
      action: 'chapter.reorder',
      entityType: 'Course',
      entityId: courseId,
      after: body,
    });
  }

  @Patch('chapters/:id')
  @RequirePermissions('courses.write')
  async updateChapter(
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(chapterInputSchema)) body: z.output<typeof chapterInputSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const { before, after } = await this.courses.updateChapter(id, body);
    await this.audit.record(auth, req, {
      action: 'chapter.update',
      entityType: 'Chapter',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  @Delete('chapters/:id')
  @HttpCode(204)
  @RequirePermissions('courses.write')
  async deleteChapter(
    @Param('id', uuid) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const chapter = await this.courses.deleteChapter(id);
    await this.audit.record(auth, req, {
      action: 'chapter.delete',
      entityType: 'Chapter',
      entityId: id,
      before: chapter,
    });
  }

  // ----- Sub-chapters -----

  @Post('chapters/:id/sub-chapters')
  @RequirePermissions('courses.write')
  async createSubChapter(
    @Param('id', uuid) chapterId: string,
    @Body(new ZodPipe(subChapterInputSchema)) body: z.output<typeof subChapterInputSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const sub = await this.courses.createSubChapter(chapterId, body);
    await this.audit.record(auth, req, {
      action: 'sub_chapter.create',
      entityType: 'SubChapter',
      entityId: sub.id,
      after: sub,
    });
    return sub;
  }

  @Put('chapters/:id/sub-chapters/order')
  @HttpCode(204)
  @RequirePermissions('courses.write')
  async reorderSubChapters(
    @Param('id', uuid) chapterId: string,
    @Body(new ZodPipe(reorderSchema)) body: z.output<typeof reorderSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    await this.courses.reorderSubChapters(chapterId, body.ids);
    await this.audit.record(auth, req, {
      action: 'sub_chapter.reorder',
      entityType: 'Chapter',
      entityId: chapterId,
      after: body,
    });
  }

  @Get('sub-chapters/:id')
  @RequirePermissions('courses.read')
  getSubChapter(@Param('id', uuid) id: string) {
    return this.courses.getSubChapter(id);
  }

  @Patch('sub-chapters/:id')
  @RequirePermissions('courses.write')
  async updateSubChapter(
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(subChapterInputSchema)) body: z.output<typeof subChapterInputSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const { before, after } = await this.courses.updateSubChapter(id, body);
    await this.audit.record(auth, req, {
      action: 'sub_chapter.update',
      entityType: 'SubChapter',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  @Post('sub-chapters/:id/move')
  @HttpCode(200)
  @RequirePermissions('courses.write')
  async moveSubChapter(
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(moveSubChapterSchema)) body: z.output<typeof moveSubChapterSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const moved = await this.courses.moveSubChapter(id, body.chapterId);
    await this.audit.record(auth, req, {
      action: 'sub_chapter.move',
      entityType: 'SubChapter',
      entityId: id,
      after: body,
    });
    return moved;
  }

  @Delete('sub-chapters/:id')
  @HttpCode(204)
  @RequirePermissions('courses.write')
  async deleteSubChapter(
    @Param('id', uuid) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const sub = await this.courses.deleteSubChapter(id);
    await this.audit.record(auth, req, {
      action: 'sub_chapter.delete',
      entityType: 'SubChapter',
      entityId: id,
      before: sub,
    });
  }

  // ----- Video -----

  @Put('sub-chapters/:id/video')
  @RequirePermissions('courses.write')
  async linkVideo(
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(videoLinkSchema)) body: z.output<typeof videoLinkSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const { before, after } = await this.courses.linkVideo(id, body);
    await this.audit.record(auth, req, {
      action: 'video.link',
      entityType: 'SubChapter',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  @Delete('sub-chapters/:id/video')
  @HttpCode(204)
  @RequirePermissions('courses.write')
  async unlinkVideo(
    @Param('id', uuid) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.courses.unlinkVideo(id);
    await this.audit.record(auth, req, {
      action: 'video.unlink',
      entityType: 'SubChapter',
      entityId: id,
      before,
    });
  }

  // ----- PDFs -----

  @Post('sub-chapters/:id/resources')
  @RequirePermissions('courses.write')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: RESOURCE_MAX_BYTES + 1, files: 1 } }),
  )
  async uploadResource(
    @Param('id', uuid) id: string,
    @UploadedFile() file: UploadedPdf | undefined,
    @Body(new ZodPipe(resourceTitleSchema)) body: z.output<typeof resourceTitleSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const resource = await this.courses.uploadResource(id, file, body.title);
    await this.audit.record(auth, req, {
      action: 'resource.upload',
      entityType: 'Resource',
      entityId: resource.id,
      after: resource,
    });
    return resource;
  }

  @Put('sub-chapters/:id/resources/order')
  @HttpCode(204)
  @RequirePermissions('courses.write')
  async reorderResources(
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(reorderSchema)) body: z.output<typeof reorderSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    await this.courses.reorderResources(id, body.ids);
    await this.audit.record(auth, req, {
      action: 'resource.reorder',
      entityType: 'SubChapter',
      entityId: id,
      after: body,
    });
  }

  @Patch('resources/:id')
  @RequirePermissions('courses.write')
  async renameResource(
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(resourceTitleSchema)) body: z.output<typeof resourceTitleSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const { before, after } = await this.courses.renameResource(id, body.title);
    await this.audit.record(auth, req, {
      action: 'resource.rename',
      entityType: 'Resource',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  @Delete('resources/:id')
  @HttpCode(204)
  @RequirePermissions('courses.write')
  async deleteResource(
    @Param('id', uuid) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const resource = await this.courses.deleteResource(id);
    await this.audit.record(auth, req, {
      action: 'resource.delete',
      entityType: 'Resource',
      entityId: id,
      before: resource,
    });
  }

  /** Staff preview of an uploaded PDF. */
  @Get('resources/:id/file')
  @RequirePermissions('courses.read')
  async resourceFile(@Param('id', uuid) id: string, @Res({ passthrough: true }) res: Response) {
    const { resource, file } = await this.courses.resourceFile(id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${encodeURIComponent(resource.title)}.pdf"`,
    );
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(file.body);
  }

  // ----- Quiz -----

  @Put('sub-chapters/:id/quiz')
  @RequirePermissions('quizzes.write')
  async saveQuiz(
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(quizSaveSchema)) body: z.output<typeof quizSaveSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const { before, after } = await this.courses.saveQuiz(id, body);
    await this.audit.record(auth, req, {
      action: 'quiz.save',
      entityType: 'Quiz',
      entityId: after?.id,
      before,
      after,
    });
    return after;
  }

  @Post('sub-chapters/:id/quiz/status')
  @HttpCode(200)
  @RequirePermissions('quizzes.write')
  async setQuizStatus(
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(quizStatusSchema)) body: z.output<typeof quizStatusSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const { before, after } = await this.courses.setQuizStatus(id, body.status);
    await this.audit.record(auth, req, {
      action: `quiz.${body.status.toLowerCase()}`,
      entityType: 'SubChapter',
      entityId: id,
      before,
      after,
    });
    return after;
  }
}
