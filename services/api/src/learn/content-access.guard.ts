import { Injectable, SetMetadata, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiError } from '../common/api-error.js';
import type { AuthedRequest } from '../common/request-context.js';
import { PrismaService } from '../database/prisma.service.js';
import { EntitlementService } from '../commerce/entitlement.service.js';

/** What the route parameter `:id` identifies. Sessions and attempts must also be the student's own. */
export type ContentKind = 'subChapter' | 'resource' | 'watchSession' | 'quizAttempt' | 'liveClass';

export const CONTENT_ACCESS = 'codeforge:content-access';
export const OUTLINE_ONLY = 'codeforge:outline-only';

/**
 * Marks a route as course content (SPEC §2.2): ContentAccessGuard then requires published
 * content and an active entitlement for its course. Every route in LearnContentController must
 * carry this or @OutlineOnly — a test fails otherwise.
 */
export const ContentAccess = (kind: ContentKind) => SetMetadata(CONTENT_ACCESS, kind);

/** Titles and durations only: allowed without a subscription. */
export const OutlineOnly = () => SetMetadata(OUTLINE_ONLY, true);

export type ContentRequest = AuthedRequest & { contentCourseId?: string };

const PUBLISHED = { status: 'PUBLISHED' as const };

@Injectable()
export class ContentAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const handler = context.getHandler();
    const kind = this.reflector.get<ContentKind | undefined>(CONTENT_ACCESS, handler);
    const outline = this.reflector.get<boolean | undefined>(OUTLINE_ONLY, handler);
    if (outline) return true;
    // Fail closed: a content route without a declared kind is never served.
    if (!kind) throw ApiError.forbidden('not_entitled', 'This content is not available.');

    const req = context.switchToHttp().getRequest<ContentRequest>();
    if (!req.student) throw ApiError.unauthorized();
    const id = String(req.params.id ?? '');
    if (!/^[0-9a-f-]{36}$/i.test(id))
      throw new ApiError(404, 'not_found', 'That item was not found.');

    const courseId = await this.courseFor(kind, id, req.student.user.id);
    if (!courseId) throw new ApiError(404, 'not_found', 'That item was not found.');
    await this.entitlements.assertActive(req.student.user.id, courseId);
    req.contentCourseId = courseId;
    return true;
  }

  /** The course of a published item, or null when it does not exist or is not published. */
  private async courseFor(kind: ContentKind, id: string, userId: string): Promise<string | null> {
    const subChapterWhere = { ...PUBLISHED, chapter: { ...PUBLISHED, course: PUBLISHED } };
    if (kind === 'subChapter') {
      const sub = await this.prisma.subChapter.findFirst({
        where: { id, ...subChapterWhere },
        select: { chapter: { select: { courseId: true } } },
      });
      return sub?.chapter.courseId ?? null;
    }
    const viaSub = { select: { chapter: { select: { courseId: true } } } } as const;
    if (kind === 'resource') {
      const resource = await this.prisma.resource.findFirst({
        where: { id, subChapter: subChapterWhere },
        select: { subChapter: viaSub },
      });
      return resource?.subChapter.chapter.courseId ?? null;
    }
    if (kind === 'liveClass') {
      const live = await this.prisma.liveClass.findFirst({
        where: { id, course: PUBLISHED },
        select: { courseId: true },
      });
      return live?.courseId ?? null;
    }
    if (kind === 'watchSession') {
      const session = await this.prisma.watchSession.findFirst({
        where: { id, userId, subChapter: subChapterWhere },
        select: { subChapter: viaSub },
      });
      return session?.subChapter.chapter.courseId ?? null;
    }
    const attempt = await this.prisma.quizAttempt.findFirst({
      where: { id, userId, quiz: { subChapter: subChapterWhere } },
      select: { quiz: { select: { subChapter: viaSub } } },
    });
    return attempt?.quiz.subChapter.chapter.courseId ?? null;
  }
}
