import { Injectable } from '@nestjs/common';
import { Clock } from '../../common/clock.js';
import { PrismaService } from '../../database/prisma.service.js';

export interface FacultyWorkloadSummary {
  liveClassesHosted: number;
  liveMinutesHosted: number;
  lecturesPublished: number;
  recordedMinutesPublished: number;
}

const ZERO: FacultyWorkloadSummary = {
  liveClassesHosted: 0,
  liveMinutesHosted: 0,
  lecturesPublished: 0,
  recordedMinutesPublished: 0,
};

/**
 * How much a faculty member has actually taught: live classes hosted (and their duration) and
 * recorded lectures published, in the courses they are listed against. A sub-chapter has no
 * individual author in the schema, so "lectures published" is every published lesson in a course
 * the faculty teaches — the same attribution the public site uses for "Teaches: …".
 */
@Injectable()
export class FacultyWorkloadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  /** One summary per faculty id, for the faculty list page. Faculty with no staff login (no
   *  adminUserId) cannot host live classes, so their live figures are always zero. */
  async summaryFor(facultyIds: string[]): Promise<Map<string, FacultyWorkloadSummary>> {
    const faculty = await this.prisma.facultyProfile.findMany({
      where: { id: { in: facultyIds } },
      select: {
        id: true,
        adminUserId: true,
        courses: { select: { courseId: true } },
      },
    });

    const result = new Map<string, FacultyWorkloadSummary>();
    for (const f of faculty) {
      const courseIds = f.courses.map((c) => c.courseId);
      const [live, lectures] = await Promise.all([
        f.adminUserId ? this.liveSummary(f.adminUserId) : { count: 0, minutes: 0 },
        courseIds.length ? this.lectureSummary(courseIds) : { count: 0, minutes: 0 },
      ]);
      result.set(f.id, {
        liveClassesHosted: live.count,
        liveMinutesHosted: live.minutes,
        lecturesPublished: lectures.count,
        recordedMinutesPublished: lectures.minutes,
      });
    }
    return result;
  }

  /** Full breakdown for one faculty member's detail page. */
  async detail(facultyId: string) {
    const faculty = await this.prisma.facultyProfile.findUnique({
      where: { id: facultyId },
      select: { id: true, adminUserId: true, courses: { select: { courseId: true } } },
    });
    if (!faculty) return null;
    const courseIds = faculty.courses.map((c) => c.courseId);

    const [liveClasses, lectures] = await Promise.all([
      faculty.adminUserId
        ? this.prisma.liveClass.findMany({
            where: { hostAdminId: faculty.adminUserId, status: { not: 'CANCELLED' } },
            orderBy: { scheduledStartAt: 'desc' },
            select: {
              id: true,
              title: true,
              status: true,
              scheduledStartAt: true,
              scheduledDurationMin: true,
              actualStartAt: true,
              actualEndAt: true,
              course: { select: { title: true } },
            },
          })
        : [],
      courseIds.length
        ? this.prisma.subChapter.findMany({
            where: { status: 'PUBLISHED', chapter: { courseId: { in: courseIds } } },
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              title: true,
              kind: true,
              createdAt: true,
              video: { select: { durationSec: true } },
              chapter: { select: { title: true, course: { select: { title: true } } } },
            },
          })
        : [],
    ]);

    const now = this.clock.now();
    return {
      liveClasses: liveClasses.map((c) => ({
        id: c.id,
        title: c.title,
        course: c.course.title,
        status: c.status,
        scheduledStartAt: c.scheduledStartAt,
        minutes: this.liveMinutes(c, now),
      })),
      lectures: lectures.map((l) => ({
        id: l.id,
        title: l.title,
        kind: l.kind,
        course: l.chapter.course.title,
        chapter: l.chapter.title,
        createdAt: l.createdAt,
        minutes: l.video ? Math.round(l.video.durationSec / 60) : 0,
      })),
    };
  }

  private liveMinutes(
    c: {
      status: string;
      scheduledDurationMin: number;
      actualStartAt: Date | null;
      actualEndAt: Date | null;
    },
    now: number,
  ): number {
    if (c.actualStartAt && c.actualEndAt) {
      return Math.max(0, Math.round((c.actualEndAt.getTime() - c.actualStartAt.getTime()) / 60000));
    }
    if (c.actualStartAt && c.status === 'LIVE') {
      return Math.max(0, Math.round((now - c.actualStartAt.getTime()) / 60000));
    }
    return c.scheduledDurationMin;
  }

  private async liveSummary(adminUserId: string) {
    const classes = await this.prisma.liveClass.findMany({
      where: { hostAdminId: adminUserId, status: { not: 'CANCELLED' } },
      select: {
        status: true,
        scheduledDurationMin: true,
        actualStartAt: true,
        actualEndAt: true,
      },
    });
    const now = this.clock.now();
    return {
      count: classes.length,
      minutes: classes.reduce((sum, c) => sum + this.liveMinutes(c, now), 0),
    };
  }

  private async lectureSummary(courseIds: string[]) {
    const lectures = await this.prisma.subChapter.findMany({
      where: { status: 'PUBLISHED', chapter: { courseId: { in: courseIds } } },
      select: { video: { select: { durationSec: true } } },
    });
    return {
      count: lectures.length,
      minutes: Math.round(lectures.reduce((sum, l) => sum + (l.video?.durationSec ?? 0), 0) / 60),
    };
  }
}

export { ZERO as ZERO_FACULTY_WORKLOAD };
