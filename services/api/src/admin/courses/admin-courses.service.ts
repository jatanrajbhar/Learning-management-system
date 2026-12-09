import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@codeforge/db';
import {
  QUIZ,
  RESOURCE_MAX_BYTES,
  type ChapterInput,
  type CourseInput,
  type QuizSaveInput,
  type SubChapterInput,
  type VideoLinkInput,
  chapterInputSchema,
  courseInputSchema,
  quizSaveSchema,
  subChapterInputSchema,
  videoLinkSchema,
} from '@codeforge/validation';
import type { z } from 'zod';
import { ApiError } from '../../common/api-error.js';
import { PrismaService } from '../../database/prisma.service.js';
import { countPdfPages, sniffFileType, StorageService } from '../../storage/storage.service.js';
import { VideoProviderService } from '../../video/video-provider.service.js';

type CourseData = z.output<typeof courseInputSchema>;
type ChapterData = z.output<typeof chapterInputSchema>;
type SubChapterData = z.output<typeof subChapterInputSchema>;
type VideoData = z.output<typeof videoLinkSchema>;
type QuizData = z.output<typeof quizSaveSchema>;
export type { ChapterInput, CourseInput, QuizSaveInput, SubChapterInput, VideoLinkInput };

const notFound = (what: string) =>
  new ApiError(HttpStatus.NOT_FOUND, 'not_found', `That ${what} was not found.`);

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** Course / chapter / sub-chapter builder, video links, PDFs and the quiz builder (SPEC §3). */
@Injectable()
export class AdminCoursesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly video: VideoProviderService,
  ) {}

  // -------------------------------------------------------------------------
  // Courses
  // -------------------------------------------------------------------------

  async list() {
    const courses = await this.prisma.course.findMany({
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      include: {
        _count: { select: { chapters: true, entitlements: true } },
        chapters: { select: { _count: { select: { subChapters: true } } } },
      },
    });
    return courses.map(({ chapters, _count, ...c }) => ({
      ...c,
      chapterCount: _count.chapters,
      subChapterCount: chapters.reduce((sum, ch) => sum + ch._count.subChapters, 0),
      studentCount: _count.entitlements,
    }));
  }

  async create(data: CourseData) {
    const last = await this.prisma.course.aggregate({ _max: { position: true } });
    try {
      return await this.prisma.course.create({
        data: {
          title: data.title,
          slug: data.slug,
          subtitle: data.subtitle ?? null,
          description: data.description,
          pricePaise: data.priceRupees,
          priceIncludesGst: data.priceIncludesGst,
          validityDays: data.validityDays,
          position: (last._max.position ?? 0) + 1,
          faculty: { create: data.facultyIds.map((facultyId, i) => ({ facultyId, position: i })) },
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw this.slugTaken();
      throw error;
    }
  }

  async get(id: string) {
    const course = await this.prisma.course.findUnique({
      where: { id },
      include: {
        faculty: {
          orderBy: { position: 'asc' },
          include: { faculty: { select: { id: true, name: true } } },
        },
        chapters: {
          orderBy: { position: 'asc' },
          include: {
            subChapters: {
              orderBy: { position: 'asc' },
              include: {
                video: {
                  select: { provider: true, externalId: true, durationSec: true, status: true },
                },
                quiz: {
                  select: {
                    status: true,
                    _count: { select: { questions: { where: { archivedAt: null } } } },
                  },
                },
                _count: { select: { resources: true } },
              },
            },
          },
        },
        _count: { select: { entitlements: true, orders: true } },
      },
    });
    if (!course) throw notFound('course');
    return {
      ...course,
      chapters: course.chapters.map((ch) => ({
        ...ch,
        subChapters: ch.subChapters.map(({ quiz, _count, ...s }) => ({
          ...s,
          resourceCount: _count.resources,
          quiz: quiz ? { status: quiz.status, questionCount: quiz._count.questions } : null,
          problems: this.subChapterProblems({
            ...s,
            quiz: quiz ? { status: quiz.status, questionCount: quiz._count.questions } : null,
          }),
        })),
      })),
    };
  }

  async update(id: string, data: CourseData) {
    const before = await this.prisma.course.findUnique({
      where: { id },
      include: { faculty: true },
    });
    if (!before) throw notFound('course');
    try {
      const after = await this.prisma.$transaction(async (tx) => {
        await tx.courseFaculty.deleteMany({ where: { courseId: id } });
        return tx.course.update({
          where: { id },
          data: {
            title: data.title,
            slug: data.slug,
            subtitle: data.subtitle ?? null,
            description: data.description,
            pricePaise: data.priceRupees,
            priceIncludesGst: data.priceIncludesGst,
            validityDays: data.validityDays,
            faculty: {
              create: data.facultyIds.map((facultyId, i) => ({ facultyId, position: i })),
            },
          },
          include: { faculty: true },
        });
      });
      return { before, after };
    } catch (error) {
      if (isUniqueViolation(error)) throw this.slugTaken();
      throw error;
    }
  }

  /** Publishing needs at least one chapter that students can actually complete. */
  async setStatus(id: string, status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED') {
    const course = await this.get(id);
    if (status === 'PUBLISHED') {
      const liveSubChapters = course.chapters
        .filter((ch) => ch.status === 'PUBLISHED')
        .flatMap((ch) => ch.subChapters.filter((s) => s.status === 'PUBLISHED'));
      if (liveSubChapters.length === 0) {
        throw ApiError.badRequest(
          'course_not_ready',
          'Publish at least one chapter with a published sub-chapter before publishing the course.',
        );
      }
    }
    const before = { status: course.status, publishedAt: course.publishedAt };
    const after = await this.prisma.course.update({
      where: { id },
      data: {
        status,
        publishedAt:
          status === 'PUBLISHED' ? (course.publishedAt ?? new Date()) : course.publishedAt,
      },
    });
    return { before, after: { status: after.status, publishedAt: after.publishedAt } };
  }

  async remove(id: string) {
    const course = await this.prisma.course.findUnique({
      where: { id },
      include: { _count: { select: { chapters: true, entitlements: true, orders: true } } },
    });
    if (!course) throw notFound('course');
    if (course._count.orders || course._count.entitlements) {
      throw ApiError.conflict(
        'course_in_use',
        'Students have bought this course. Archive it instead of deleting it.',
      );
    }
    if (course._count.chapters) {
      throw ApiError.conflict(
        'course_not_empty',
        'Delete its chapters first, or archive the course.',
      );
    }
    await this.prisma.course.delete({ where: { id } });
    return course;
  }

  // -------------------------------------------------------------------------
  // Chapters
  // -------------------------------------------------------------------------

  async createChapter(courseId: string, data: ChapterData) {
    if (!(await this.prisma.course.count({ where: { id: courseId } }))) throw notFound('course');
    const last = await this.prisma.chapter.aggregate({
      where: { courseId },
      _max: { position: true },
    });
    if (data.status === 'PUBLISHED') {
      throw ApiError.badRequest(
        'chapter_empty',
        'Add and publish a sub-chapter before publishing the chapter.',
      );
    }
    return this.prisma.chapter.create({
      data: {
        courseId,
        title: data.title,
        summary: data.summary ?? null,
        status: data.status,
        position: (last._max.position ?? 0) + 1,
      },
    });
  }

  async updateChapter(id: string, data: ChapterData) {
    const before = await this.prisma.chapter.findUnique({
      where: { id },
      include: { subChapters: { select: { status: true } } },
    });
    if (!before) throw notFound('chapter');
    if (data.status === 'PUBLISHED' && !before.subChapters.some((s) => s.status === 'PUBLISHED')) {
      throw ApiError.badRequest(
        'chapter_empty',
        'Publish at least one sub-chapter in this chapter first.',
      );
    }
    const after = await this.prisma.chapter.update({
      where: { id },
      data: { title: data.title, summary: data.summary ?? null, status: data.status },
    });
    const { subChapters: _subChapters, ...beforeChapter } = before;
    return { before: beforeChapter, after };
  }

  async deleteChapter(id: string) {
    const chapter = await this.prisma.chapter.findUnique({
      where: { id },
      include: { _count: { select: { subChapters: true } } },
    });
    if (!chapter) throw notFound('chapter');
    if (chapter._count.subChapters) {
      throw ApiError.conflict('chapter_not_empty', 'Move or delete its sub-chapters first.');
    }
    await this.prisma.chapter.delete({ where: { id } });
    await this.renumber('chapter', { courseId: chapter.courseId });
    return chapter;
  }

  /** The new order must list exactly the course's chapters (protects against stale screens). */
  async reorderChapters(courseId: string, ids: string[]) {
    const existing = await this.prisma.chapter.findMany({
      where: { courseId },
      select: { id: true },
    });
    this.assertSameSet(
      existing.map((c) => c.id),
      ids,
    );
    await this.prisma.$transaction(
      ids.map((id, index) =>
        this.prisma.chapter.update({ where: { id }, data: { position: index + 1 } }),
      ),
    );
  }

  // -------------------------------------------------------------------------
  // Sub-chapters
  // -------------------------------------------------------------------------

  async createSubChapter(chapterId: string, data: SubChapterData) {
    if (!(await this.prisma.chapter.count({ where: { id: chapterId } }))) throw notFound('chapter');
    if (data.status === 'PUBLISHED') {
      throw ApiError.badRequest(
        'sub_chapter_not_ready',
        'Link a video and publish the quiz before publishing.',
      );
    }
    const last = await this.prisma.subChapter.aggregate({
      where: { chapterId },
      _max: { position: true },
    });
    return this.prisma.subChapter.create({
      data: {
        chapterId,
        title: data.title,
        summary: data.summary ?? null,
        isRequired: data.isRequired,
        status: 'DRAFT',
        position: (last._max.position ?? 0) + 1,
        quiz: { create: {} },
      },
    });
  }

  async getSubChapter(id: string) {
    const sub = await this.prisma.subChapter.findUnique({
      where: { id },
      include: {
        chapter: {
          select: {
            id: true,
            title: true,
            position: true,
            course: { select: { id: true, title: true } },
          },
        },
        video: true,
        resources: { orderBy: { position: 'asc' } },
        quiz: {
          include: {
            questions: {
              where: { archivedAt: null },
              orderBy: { position: 'asc' },
              include: {
                options: { orderBy: { position: 'asc' } },
                _count: { select: { answers: true } },
              },
            },
          },
        },
        _count: { select: { lessonProgress: true } },
      },
    });
    if (!sub) throw notFound('sub-chapter');
    const quiz = sub.quiz
      ? {
          id: sub.quiz.id,
          status: sub.quiz.status,
          publishedAt: sub.quiz.publishedAt,
          questions: sub.quiz.questions.map(({ _count, ...q }) => ({
            ...q,
            attemptCount: _count.answers,
          })),
        }
      : null;
    return {
      ...sub,
      quiz,
      studentsStarted: sub._count.lessonProgress,
      videoLookupAvailable: this.video.canLookUpVdoCipher,
      problems: this.subChapterProblems({
        ...sub,
        quiz: quiz ? { status: quiz.status, questionCount: quiz.questions.length } : null,
      }),
    };
  }

  async updateSubChapter(id: string, data: SubChapterData) {
    const current = await this.getSubChapter(id);
    if (data.status === 'PUBLISHED') {
      const problems = this.subChapterProblems({
        isRequired: data.isRequired,
        video: current.video,
        quiz: current.quiz
          ? { status: current.quiz.status, questionCount: current.quiz.questions.length }
          : null,
      });
      if (problems.length) {
        throw ApiError.badRequest(
          'sub_chapter_not_ready',
          `Not ready to publish: ${problems.join(' ')}`,
        );
      }
    }
    const before = {
      title: current.title,
      summary: current.summary,
      isRequired: current.isRequired,
      status: current.status,
    };
    const after = await this.prisma.subChapter.update({
      where: { id },
      data: {
        title: data.title,
        summary: data.summary ?? null,
        isRequired: data.isRequired,
        status: data.status,
      },
    });
    // A chapter left with no published sub-chapters goes back to draft.
    if (data.status === 'DRAFT') {
      const stillLive = await this.prisma.subChapter.count({
        where: { chapterId: after.chapterId, status: 'PUBLISHED' },
      });
      if (!stillLive)
        await this.prisma.chapter.update({
          where: { id: after.chapterId },
          data: { status: 'DRAFT' },
        });
    }
    return { before, after };
  }

  async deleteSubChapter(id: string) {
    const sub = await this.prisma.subChapter.findUnique({
      where: { id },
      include: {
        resources: true,
        quiz: { include: { _count: { select: { attempts: true } } } },
        _count: { select: { lessonProgress: true, watchSessions: true } },
      },
    });
    if (!sub) throw notFound('sub-chapter');
    if (
      sub._count.lessonProgress ||
      sub._count.watchSessions ||
      (sub.quiz?._count.attempts ?? 0) > 0
    ) {
      throw ApiError.conflict(
        'sub_chapter_in_use',
        'Students have already started this sub-chapter. Unpublish it instead of deleting it.',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      if (sub.quiz) {
        await tx.question.deleteMany({ where: { quizId: sub.quiz.id } });
        await tx.quiz.delete({ where: { id: sub.quiz.id } });
      }
      await tx.resource.deleteMany({ where: { subChapterId: id } });
      await tx.subChapter.delete({ where: { id } });
      if (sub.videoAssetId) {
        await tx.videoAsset.deleteMany({
          where: { id: sub.videoAssetId, liveClassRecording: null },
        });
      }
    });
    await Promise.all(sub.resources.map((r) => this.storage.delete(r.fileKey)));
    await this.renumber('subChapter', { chapterId: sub.chapterId });
    return sub;
  }

  async reorderSubChapters(chapterId: string, ids: string[]) {
    const existing = await this.prisma.subChapter.findMany({
      where: { chapterId },
      select: { id: true },
    });
    this.assertSameSet(
      existing.map((s) => s.id),
      ids,
    );
    await this.prisma.$transaction(
      ids.map((id, index) =>
        this.prisma.subChapter.update({ where: { id }, data: { position: index + 1 } }),
      ),
    );
  }

  /** Move to another chapter of the same course; placed last. */
  async moveSubChapter(id: string, targetChapterId: string) {
    const sub = await this.prisma.subChapter.findUnique({
      where: { id },
      include: { chapter: true },
    });
    const target = await this.prisma.chapter.findUnique({ where: { id: targetChapterId } });
    if (!sub) throw notFound('sub-chapter');
    if (!target) throw notFound('chapter');
    if (target.courseId !== sub.chapter.courseId) {
      throw ApiError.badRequest(
        'wrong_course',
        'A sub-chapter can only move within its own course.',
      );
    }
    if (target.id === sub.chapterId) return sub;
    const last = await this.prisma.subChapter.aggregate({
      where: { chapterId: target.id },
      _max: { position: true },
    });
    const moved = await this.prisma.subChapter.update({
      where: { id },
      data: { chapterId: target.id, position: (last._max.position ?? 0) + 1 },
    });
    await this.renumber('subChapter', { chapterId: sub.chapterId });
    return moved;
  }

  // -------------------------------------------------------------------------
  // Video (SPEC §2.4: VdoCipher behind a provider interface)
  // -------------------------------------------------------------------------

  async linkVideo(subChapterId: string, data: VideoData) {
    const sub = await this.prisma.subChapter.findUnique({ where: { id: subChapterId } });
    if (!sub) throw notFound('sub-chapter');

    let durationSec = data.durationMinutes ? Math.round(data.durationMinutes * 60) : 0;
    let title = data.title ?? sub.title;
    let ready = true;
    if (data.provider === 'VDOCIPHER' && this.video.canLookUpVdoCipher) {
      const meta = await this.video.lookUpVdoCipher(data.externalId);
      durationSec = meta.durationSec || durationSec;
      title = data.title ?? meta.title ?? title;
      ready = meta.ready;
    }
    if (!durationSec) {
      throw ApiError.badRequest('duration_required', 'Enter the running time in minutes.', {
        durationMinutes: 'Enter the running time in minutes.',
      });
    }

    const existing = await this.prisma.videoAsset.findUnique({
      where: { provider_externalId: { provider: data.provider, externalId: data.externalId } },
      include: { subChapter: { select: { id: true, title: true } } },
    });
    if (existing?.subChapter && existing.subChapter.id !== subChapterId) {
      throw ApiError.conflict(
        'video_in_use',
        `This video is already linked to “${existing.subChapter.title}”.`,
        {
          externalId: 'This video is already linked to another sub-chapter.',
        },
      );
    }

    const before = sub.videoAssetId
      ? await this.prisma.videoAsset.findUnique({ where: { id: sub.videoAssetId } })
      : null;
    const asset = await this.prisma.$transaction(async (tx) => {
      const saved = existing
        ? await tx.videoAsset.update({
            where: { id: existing.id },
            data: { title, durationSec, status: ready ? 'READY' : 'PROCESSING' },
          })
        : await tx.videoAsset.create({
            data: {
              provider: data.provider,
              externalId: data.externalId,
              title,
              durationSec,
              status: ready ? 'READY' : 'PROCESSING',
            },
          });
      await tx.subChapter.update({ where: { id: subChapterId }, data: { videoAssetId: saved.id } });
      if (before && before.id !== saved.id) {
        await tx.videoAsset.deleteMany({ where: { id: before.id, liveClassRecording: null } });
      }
      return saved;
    });
    return { before, after: asset };
  }

  async unlinkVideo(subChapterId: string) {
    const sub = await this.prisma.subChapter.findUnique({
      where: { id: subChapterId },
      include: { video: true },
    });
    if (!sub) throw notFound('sub-chapter');
    if (sub.status === 'PUBLISHED') {
      throw ApiError.conflict(
        'sub_chapter_published',
        'Unpublish the sub-chapter before removing its video.',
      );
    }
    if (!sub.video) return null;
    await this.prisma.$transaction(async (tx) => {
      await tx.subChapter.update({ where: { id: subChapterId }, data: { videoAssetId: null } });
      await tx.videoAsset.deleteMany({ where: { id: sub.video!.id, liveClassRecording: null } });
    });
    return sub.video;
  }

  // -------------------------------------------------------------------------
  // Study PDFs (streamed through the API — never public URLs)
  // -------------------------------------------------------------------------

  async uploadResource(
    subChapterId: string,
    file: { buffer: Buffer; size: number; originalname: string } | undefined,
    title: string,
  ) {
    if (!(await this.prisma.subChapter.count({ where: { id: subChapterId } })))
      throw notFound('sub-chapter');
    if (!file)
      throw ApiError.badRequest('file_required', 'Choose a PDF to upload.', {
        file: 'Choose a PDF file.',
      });
    if (file.size > RESOURCE_MAX_BYTES) {
      throw ApiError.badRequest('file_too_large', 'PDFs can be up to 25 MB.', {
        file: 'PDFs can be up to 25 MB.',
      });
    }
    if (sniffFileType(file.buffer) !== 'pdf') {
      throw ApiError.badRequest('not_a_pdf', 'That file is not a PDF.', {
        file: 'That file is not a PDF.',
      });
    }
    const key = `resources/${subChapterId}/${randomUUID()}.pdf`;
    await this.storage.put(key, file.buffer, 'application/pdf');
    const last = await this.prisma.resource.aggregate({
      where: { subChapterId },
      _max: { position: true },
    });
    return this.prisma.resource.create({
      data: {
        subChapterId,
        title,
        fileKey: key,
        fileSizeBytes: file.size,
        pageCount: countPdfPages(file.buffer),
        position: (last._max.position ?? 0) + 1,
      },
    });
  }

  async renameResource(id: string, title: string) {
    const before = await this.prisma.resource.findUnique({ where: { id } });
    if (!before) throw notFound('PDF');
    const after = await this.prisma.resource.update({ where: { id }, data: { title } });
    return { before, after };
  }

  async deleteResource(id: string) {
    const resource = await this.prisma.resource.findUnique({ where: { id } });
    if (!resource) throw notFound('PDF');
    await this.prisma.resource.delete({ where: { id } });
    await this.storage.delete(resource.fileKey);
    await this.renumber('resource', { subChapterId: resource.subChapterId });
    return resource;
  }

  async reorderResources(subChapterId: string, ids: string[]) {
    const existing = await this.prisma.resource.findMany({
      where: { subChapterId },
      select: { id: true },
    });
    this.assertSameSet(
      existing.map((r) => r.id),
      ids,
    );
    await this.prisma.$transaction(
      ids.map((id, index) =>
        this.prisma.resource.update({ where: { id }, data: { position: index + 1 } }),
      ),
    );
  }

  async resourceFile(id: string) {
    const resource = await this.prisma.resource.findUnique({ where: { id } });
    if (!resource) throw notFound('PDF');
    return { resource, file: await this.storage.get(resource.fileKey) };
  }

  // -------------------------------------------------------------------------
  // Quiz builder (SPEC §2.6; plan decision D3 on editing attempted questions)
  // -------------------------------------------------------------------------

  /**
   * Saves the question set. Questions that students have answered are never edited in a way
   * that changes their meaning: if the options or the correct answer change, the old question
   * is archived and a replacement is created, so past attempts stay accurate.
   */
  async saveQuiz(subChapterId: string, data: QuizData) {
    const sub = await this.prisma.subChapter.findUnique({
      where: { id: subChapterId },
      include: { quiz: true },
    });
    if (!sub) throw notFound('sub-chapter');
    const quiz = sub.quiz ?? (await this.prisma.quiz.create({ data: { subChapterId } }));

    if (quiz.status === 'PUBLISHED' && data.questions.length !== QUIZ.POOL_SIZE) {
      throw ApiError.badRequest(
        'quiz_published',
        `A published quiz must keep exactly ${QUIZ.POOL_SIZE} questions. Unpublish it to work on fewer.`,
      );
    }

    const before = await this.quizSnapshot(quiz.id);
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.question.findMany({
        where: { quizId: quiz.id, archivedAt: null },
        include: {
          options: { orderBy: { position: 'asc' } },
          _count: { select: { answers: true } },
        },
      });
      const byId = new Map(current.map((q) => [q.id, q]));
      const keep = new Set(data.questions.map((q) => q.id).filter(Boolean));
      for (const id of data.questions.map((q) => q.id).filter((id): id is string => Boolean(id))) {
        if (!byId.has(id))
          throw ApiError.badRequest(
            'unknown_question',
            'One of the questions no longer exists. Reload the page.',
          );
      }

      // Removed questions: archive if answered, otherwise delete.
      for (const q of current.filter((q) => !keep.has(q.id))) {
        if (q._count.answers > 0)
          await tx.question.update({ where: { id: q.id }, data: { archivedAt: new Date() } });
        else await tx.question.delete({ where: { id: q.id } });
      }

      // Positions are temporarily offset so the new order never collides.
      for (const [index, input] of data.questions.entries()) {
        const position = index + 1;
        const existing = input.id ? byId.get(input.id) : undefined;
        const optionsChanged =
          !existing ||
          existing.options.length !== input.options.length ||
          existing.options.some(
            (o, i) =>
              o.text !== input.options[i]!.text || o.isCorrect !== input.options[i]!.isCorrect,
          );

        if (existing && (!optionsChanged || existing._count.answers === 0)) {
          await tx.question.update({
            where: { id: existing.id },
            data: { prompt: input.prompt, explanation: input.explanation ?? null, position },
          });
          if (optionsChanged) {
            await tx.questionOption.deleteMany({ where: { questionId: existing.id } });
            await tx.questionOption.createMany({
              data: input.options.map((o, i) => ({
                questionId: existing.id,
                position: i + 1,
                text: o.text,
                isCorrect: o.isCorrect,
              })),
            });
          }
          continue;
        }
        if (existing) {
          // Answered and its options changed: archive and replace.
          await tx.question.update({
            where: { id: existing.id },
            data: { archivedAt: new Date() },
          });
        }
        await tx.question.create({
          data: {
            quizId: quiz.id,
            position,
            prompt: input.prompt,
            explanation: input.explanation ?? null,
            replacesId: existing?.id ?? null,
            options: {
              create: input.options.map((o, i) => ({
                position: i + 1,
                text: o.text,
                isCorrect: o.isCorrect,
              })),
            },
          },
        });
      }
    });
    return { before, after: await this.quizSnapshot(quiz.id) };
  }

  async setQuizStatus(subChapterId: string, status: 'DRAFT' | 'PUBLISHED') {
    const sub = await this.prisma.subChapter.findUnique({
      where: { id: subChapterId },
      include: {
        quiz: {
          include: {
            questions: { where: { archivedAt: null }, include: { options: true } },
          },
        },
      },
    });
    if (!sub?.quiz) throw notFound('quiz');
    if (status === 'PUBLISHED') {
      const qs = sub.quiz.questions;
      const valid =
        qs.length === QUIZ.POOL_SIZE &&
        qs.every(
          (q) =>
            q.options.length === QUIZ.OPTIONS_PER_QUESTION &&
            q.options.filter((o) => o.isCorrect).length === 1,
        );
      if (!valid) {
        throw ApiError.badRequest(
          'quiz_incomplete',
          `A quiz needs exactly ${QUIZ.POOL_SIZE} questions, each with ${QUIZ.OPTIONS_PER_QUESTION} options and one correct answer.`,
        );
      }
    } else if (sub.status === 'PUBLISHED' && sub.isRequired) {
      throw ApiError.conflict(
        'sub_chapter_published',
        'Students need this quiz to continue. Unpublish the sub-chapter first.',
      );
    }
    const quiz = await this.prisma.quiz.update({
      where: { id: sub.quiz.id },
      data: { status, publishedAt: status === 'PUBLISHED' ? new Date() : sub.quiz.publishedAt },
    });
    return { before: { status: sub.quiz.status }, after: { status: quiz.status } };
  }

  // -------------------------------------------------------------------------

  private subChapterProblems(s: {
    isRequired: boolean;
    video: { status: string } | null;
    quiz: { status: string; questionCount: number } | null;
  }): string[] {
    const problems: string[] = [];
    if (!s.video) problems.push('Link a video.');
    else if (s.video.status !== 'READY')
      problems.push('The video is still processing at the video host.');
    if (s.isRequired) {
      if (!s.quiz || s.quiz.questionCount !== QUIZ.POOL_SIZE)
        problems.push(`Write all ${QUIZ.POOL_SIZE} quiz questions.`);
      else if (s.quiz.status !== 'PUBLISHED') problems.push('Publish the quiz.');
    }
    return problems;
  }

  private async quizSnapshot(quizId: string) {
    const quiz = await this.prisma.quiz.findUnique({
      where: { id: quizId },
      include: {
        questions: {
          where: { archivedAt: null },
          orderBy: { position: 'asc' },
          include: { options: { orderBy: { position: 'asc' } } },
        },
      },
    });
    return quiz;
  }

  private assertSameSet(existing: string[], proposed: string[]) {
    const a = new Set(existing);
    const b = new Set(proposed);
    if (a.size !== b.size || proposed.length !== b.size || [...a].some((id) => !b.has(id))) {
      throw ApiError.conflict(
        'stale_order',
        'The list has changed since you opened it. Reload and try again.',
      );
    }
  }

  /** Close gaps in positions after a delete or move. */
  private async renumber(
    model: 'chapter' | 'subChapter' | 'resource',
    where: Record<string, string>,
  ) {
    const delegate = this.prisma[model] as unknown as {
      findMany(args: object): Promise<{ id: string }[]>;
      update(args: object): Prisma.PrismaPromise<unknown>;
    };
    const rows = await delegate.findMany({
      where,
      orderBy: { position: 'asc' },
      select: { id: true },
    });
    await this.prisma.$transaction(
      rows.map((row, index) =>
        delegate.update({ where: { id: row.id }, data: { position: index + 1 } }),
      ),
    );
  }

  private slugTaken() {
    return ApiError.conflict('slug_taken', 'Another course already uses that web address.', {
      slug: 'Another course already uses that web address.',
    });
  }
}
