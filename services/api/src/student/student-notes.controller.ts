import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { noteCreateSchema, noteUpdateSchema } from '@codeforge/validation';
import { z } from 'zod';
import { uuidParam } from '../admin/common/params.js';
import { StudentAuthGuard } from '../auth/student-auth.guard.js';
import { ApiError } from '../common/api-error.js';
import { Clock } from '../common/clock.js';
import { CurrentStudent, type StudentAuth } from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { activeWhere } from '../commerce/entitlement.service.js';
import { PrismaService } from '../database/prisma.service.js';

const MAX_NOTES_PER_LECTURE = 200;
const listQuerySchema = z.object({ subChapterId: z.string().uuid().optional() });

/** A student's private notes on lectures, optionally pinned to a moment in the video. */
@Controller('learn')
@UseGuards(StudentAuthGuard)
export class StudentNotesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  /** The student's notes, newest first: for one lecture, or across every lecture. */
  @Get('notes')
  async list(
    @Query(new ZodPipe(listQuerySchema)) query: z.output<typeof listQuerySchema>,
    @CurrentStudent() auth: StudentAuth,
  ) {
    const rows = await this.prisma.lessonNote.findMany({
      where: { userId: auth.user.id, ...(query.subChapterId ? { subChapterId: query.subChapterId } : {}) },
      orderBy: query.subChapterId
        ? [{ positionSec: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }]
        : { updatedAt: 'desc' },
      take: 500,
      include: {
        subChapter: {
          select: {
            id: true,
            title: true,
            position: true,
            chapter: { select: { position: true, course: { select: { slug: true, title: true } } } },
          },
        },
      },
    });
    return {
      notes: rows.map((n) => ({
        id: n.id,
        body: n.body,
        positionSec: n.positionSec,
        createdAt: n.createdAt,
        updatedAt: n.updatedAt,
        lecture: {
          id: n.subChapter.id,
          label: `${n.subChapter.chapter.position}.${n.subChapter.position}`,
          title: n.subChapter.title,
          courseSlug: n.subChapter.chapter.course.slug,
          courseTitle: n.subChapter.chapter.course.title,
        },
      })),
    };
  }

  @Post('sub-chapters/:id/notes')
  async create(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(noteCreateSchema)) body: z.output<typeof noteCreateSchema>,
    @CurrentStudent() auth: StudentAuth,
  ) {
    const sub = await this.prisma.subChapter.findFirst({
      where: { id, status: 'PUBLISHED', chapter: { status: 'PUBLISHED', course: { status: 'PUBLISHED' } } },
      select: { chapter: { select: { courseId: true } } },
    });
    if (!sub) throw new ApiError(404, 'not_found', 'That lecture was not found.');
    // Notes belong with the lecture, so they follow the same rule as the lecture itself.
    const entitled = await this.prisma.entitlement.findFirst({
      where: { userId: auth.user.id, courseId: sub.chapter.courseId, ...activeWhere(new Date(this.clock.now())) },
      select: { id: true },
    });
    if (!entitled) {
      throw new ApiError(403, 'locked', 'Subscribe to this course to take notes on its lectures.');
    }
    const count = await this.prisma.lessonNote.count({ where: { userId: auth.user.id, subChapterId: id } });
    if (count >= MAX_NOTES_PER_LECTURE) {
      throw ApiError.badRequest('too_many_notes', `You can keep up to ${MAX_NOTES_PER_LECTURE} notes on a lecture.`, {
        body: 'Delete an older note to add a new one.',
      });
    }
    const note = await this.prisma.lessonNote.create({
      data: { userId: auth.user.id, subChapterId: id, body: body.body, positionSec: body.positionSec ?? null },
    });
    return { id: note.id, body: note.body, positionSec: note.positionSec, createdAt: note.createdAt, updatedAt: note.updatedAt };
  }

  @Patch('notes/:id')
  async update(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(noteUpdateSchema)) body: z.output<typeof noteUpdateSchema>,
    @CurrentStudent() auth: StudentAuth,
  ) {
    const found = await this.prisma.lessonNote.updateMany({
      where: { id, userId: auth.user.id },
      data: { body: body.body },
    });
    if (!found.count) throw new ApiError(404, 'not_found', 'That note was not found.');
    return { id, body: body.body };
  }

  @Delete('notes/:id')
  @HttpCode(204)
  async remove(@Param('id', uuidParam) id: string, @CurrentStudent() auth: StudentAuth) {
    const found = await this.prisma.lessonNote.deleteMany({ where: { id, userId: auth.user.id } });
    if (!found.count) throw new ApiError(404, 'not_found', 'That note was not found.');
  }
}
