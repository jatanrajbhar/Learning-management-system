import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import { dashboardQuerySchema, percent, quizAnalyticsQuerySchema } from '@codeforge/validation';
import type { Response } from 'express';
import type { z } from 'zod';
import { AdminAuthGuard, RequirePermissions } from '../../admin-auth/admin-auth.guard.js';
import { istStamp, toCsv } from '../../common/csv.js';
import { ZodPipe } from '../../common/zod.pipe.js';
import { AdminAnalyticsService } from './admin-analytics.service.js';

const csvHeaders = (res: Response, name: string) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${name}-${istStamp(new Date()).slice(0, 10)}.csv"`,
  );
  res.setHeader('Cache-Control', 'private, no-store');
};
const rupees = (paise: number) => (paise / 100).toFixed(2);
const pct = (v: number | null) => (v === null ? '' : String(v));

/** ADMIN dashboard and quiz analytics (SPEC §3). */
@Controller('admin/analytics')
@UseGuards(AdminAuthGuard)
export class AdminAnalyticsController {
  constructor(private readonly analytics: AdminAnalyticsService) {}

  @Get('dashboard')
  @RequirePermissions('analytics.read')
  dashboard(@Query(new ZodPipe(dashboardQuerySchema)) q: z.output<typeof dashboardQuerySchema>) {
    return this.analytics.dashboard(q.days);
  }

  /** The daily series behind the dashboard charts. */
  @Get('dashboard.csv')
  @RequirePermissions('analytics.read')
  async dashboardCsv(
    @Query(new ZodPipe(dashboardQuerySchema)) q: z.output<typeof dashboardQuerySchema>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { series } = await this.analytics.dashboard(q.days);
    csvHeaders(res, `daily-figures-${q.days}d`);
    return toCsv(
      ['Date (IST)', 'Received (₹)', 'Refunded (₹)', 'New registrations', 'Students who watched'],
      series.revenue.map((r, i) => [
        r.day,
        rupees(r.value),
        rupees(series.refunds[i]!.value),
        series.registrations[i]!.value,
        series.learners[i]!.value,
      ]),
    );
  }

  @Get('quizzes')
  @RequirePermissions('analytics.read')
  async quizzes(
    @Query(new ZodPipe(quizAnalyticsQuerySchema)) q: z.output<typeof quizAnalyticsQuerySchema>,
  ) {
    const { questions: _all, ...rest } = await this.analytics.quizzes(q.courseId, q.minAnswers);
    return { ...rest, hardest: rest.hardest.slice(0, 25) };
  }

  @Get('quizzes/sub-chapters.csv')
  @RequirePermissions('analytics.read')
  async subChaptersCsv(
    @Query(new ZodPipe(quizAnalyticsQuerySchema)) q: z.output<typeof quizAnalyticsQuerySchema>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = await this.analytics.quizzes(q.courseId, q.minAnswers);
    csvHeaders(res, 'quiz-pass-rates');
    return toCsv(
      [
        'Course',
        'Sub-chapter',
        'Title',
        'Published',
        'Students',
        'Attempts',
        'Pass rate %',
        'First-attempt pass rate %',
        'Average score (of 3)',
        'Attempts per student',
      ],
      data.subChapters.map((s) => [
        data.course.title,
        s.label,
        s.title,
        s.published ? 'Yes' : 'No',
        s.students,
        s.attempts,
        pct(s.passRate),
        pct(s.firstAttemptPassRate),
        s.averageScore ?? '',
        s.attemptsPerStudent ?? '',
      ]),
    );
  }

  /** Every question, hardest first; questions below the minimum sample are listed after. */
  @Get('quizzes/questions.csv')
  @RequirePermissions('analytics.read')
  async questionsCsv(
    @Query(new ZodPipe(quizAnalyticsQuerySchema)) q: z.output<typeof quizAnalyticsQuerySchema>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = await this.analytics.quizzes(q.courseId, q.minAnswers);
    const ranked = new Set(data.hardest.map((h) => h.questionId));
    const rest = data.questions.filter((x) => !ranked.has(x.questionId));
    csvHeaders(res, 'quiz-questions');
    return toCsv(
      [
        'Course',
        'Sub-chapter',
        'Question',
        'Archived',
        'Correct answer',
        'Times answered',
        'Times wrong',
        'Wrong %',
        'Most chosen wrong answer',
        'Times chosen',
      ],
      [...data.hardest, ...rest].map((x) => [
        data.course.title,
        x.label,
        x.prompt,
        x.archived ? 'Yes' : 'No',
        x.correctOption,
        x.answered,
        x.wrong,
        pct(percent(x.wrong, x.answered)),
        x.commonWrongOption?.text ?? '',
        x.commonWrongOption?.count ?? '',
      ]),
    );
  }
}
