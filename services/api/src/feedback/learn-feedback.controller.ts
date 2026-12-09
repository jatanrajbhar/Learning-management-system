import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { feedbackSchema } from '@codeforge/validation';
import type { z } from 'zod';
import { StudentAuthGuard } from '../auth/student-auth.guard.js';
import { ApiError } from '../common/api-error.js';
import { CurrentStudent, type StudentAuth } from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { PrismaService } from '../database/prisma.service.js';

type FeedbackData = z.output<typeof feedbackSchema>;

/**
 * Student feedback (LEARN "Give feedback"). A student can say what they think of a course, the
 * teaching, live classes or the platform; it goes straight to the ADMIN feedback inbox.
 */
@Controller('learn/feedback')
@UseGuards(StudentAuthGuard)
export class LearnFeedbackController {
  constructor(private readonly prisma: PrismaService) {}

  @Post()
  async create(
    @Body(new ZodPipe(feedbackSchema)) body: FeedbackData,
    @CurrentStudent() auth: StudentAuth,
  ) {
    if (body.courseId) {
      const entitled = await this.prisma.entitlement.findFirst({
        where: { userId: auth.user.id, courseId: body.courseId },
        select: { id: true },
      });
      if (!entitled) {
        throw ApiError.badRequest(
          'not_enrolled',
          'You can only give feedback on a course you have access to.',
          { courseId: 'Choose a course you are enrolled in.' },
        );
      }
    }
    const feedback = await this.prisma.feedback.create({
      data: {
        userId: auth.user.id,
        courseId: body.courseId ?? null,
        category: body.category,
        rating: body.rating,
        message: body.message,
      },
    });
    return {
      id: feedback.id,
      createdAt: feedback.createdAt,
      message: 'Thank you — your feedback has been sent to the academy.',
    };
  }

  /** The student's own feedback, most recent first, so they can see whether it was reviewed. */
  @Get()
  async mine(@CurrentStudent() auth: StudentAuth) {
    const rows = await this.prisma.feedback.findMany({
      where: { userId: auth.user.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { course: { select: { title: true, slug: true } } },
    });
    return {
      feedback: rows.map((f) => ({
        id: f.id,
        category: f.category,
        rating: f.rating,
        message: f.message,
        status: f.status,
        adminNote: f.status === 'REVIEWED' ? f.adminNote : null,
        course: f.course,
        createdAt: f.createdAt,
      })),
    };
  }
}
