import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type User } from '@codeforge/db';
import { afterFailure, isQuizPassed, pickQuestions, QUIZ, SETTING_DEFAULTS } from '@codeforge/validation';
import { randomInt } from 'node:crypto';
import { ApiError } from '../common/api-error.js';
import { Clock } from '../common/clock.js';
import { PrismaService } from '../database/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { CertificateService } from '../certificates/certificate.service.js';
import { LeaderboardService } from '../leaderboard/leaderboard.service.js';
import { ProgressService } from './progress.service.js';

/** Cryptographic randomness in [0, 1) for question and option order. */
const secureRandom = () => randomInt(0, 2 ** 31) / 2 ** 31;

const attemptInclude = {
  answers: {
    orderBy: { position: 'asc' },
    include: { question: { include: { options: true } } },
  },
} satisfies Prisma.QuizAttemptInclude;
type AttemptWithAnswers = Prisma.QuizAttemptGetPayload<{ include: typeof attemptInclude }>;

/**
 * The test after each video (SPEC §2.6). The server draws 3 of the 6 questions and shuffles their
 * options; the browser receives the correct option and explanation for a question only after the
 * student has answered it (CLAUDE.md). Each answer is checked and locked on its own.
 */
@Injectable()
export class QuizService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly progress: ProgressService,
    private readonly settings: SettingsService,
    private readonly clock: Clock,
    private readonly leaderboard: LeaderboardService,
    private readonly certificates: CertificateService,
  ) {}

  private readonly logger = new Logger(QuizService.name);

  /** Starts an attempt, or returns the unfinished one. */
  async start(user: User, subChapterId: string, courseId: string) {
    await this.progress.assertOpen(user.id, subChapterId, courseId);
    const quiz = await this.prisma.quiz.findUnique({
      where: { subChapterId },
      include: {
        questions: {
          where: { archivedAt: null },
          include: { options: { orderBy: { position: 'asc' } } },
        },
      },
    });
    if (!quiz || quiz.status !== 'PUBLISHED') {
      throw new ApiError(404, 'no_quiz', 'This sub-chapter has no test.');
    }
    const lp = await this.prisma.lessonProgress.findUnique({
      where: { userId_subChapterId: { userId: user.id, subChapterId } },
    });
    if (lp?.quizPassedAt)
      throw ApiError.conflict('already_passed', 'You have already passed this test.');
    if (!lp?.videoCompletedAt) {
      throw ApiError.forbidden(
        'video_incomplete',
        'The test opens after you have watched the lecture.',
      );
    }
    if (lp.rewatchRequired) {
      throw ApiError.forbidden(
        'rewatch_required',
        'Watch the lecture again before your next attempt.',
      );
    }

    const open = await this.prisma.quizAttempt.findFirst({
      where: { userId: user.id, quizId: quiz.id, completedAt: null },
      include: attemptInclude,
    });
    if (open) return this.view(open);

    if (quiz.questions.length < QUIZ.QUESTIONS_PER_ATTEMPT) {
      throw ApiError.conflict(
        'quiz_unavailable',
        'This test is being updated. Please try again later.',
      );
    }
    const picked = pickQuestions(
      quiz.questions.map((q) => ({ id: q.id, optionIds: q.options.map((o) => o.id) })),
      secureRandom,
    );
    try {
      const attempt = await this.prisma.$transaction(async (tx) => {
        const previous = await tx.quizAttempt.count({
          where: { userId: user.id, quizId: quiz.id },
        });
        return tx.quizAttempt.create({
          data: {
            userId: user.id,
            quizId: quiz.id,
            attemptNumber: previous + 1,
            isFirstAttempt: previous === 0,
            startedAt: new Date(this.clock.now()),
            answers: {
              create: picked.map((p, i) => ({
                questionId: p.questionId,
                position: i + 1,
                optionOrder: p.optionOrder,
              })),
            },
          },
          include: attemptInclude,
        });
      });
      return this.view(attempt);
    } catch (error) {
      // Two clicks at once: the unique attempt number keeps one; return it.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existing = await this.prisma.quizAttempt.findFirstOrThrow({
          where: { userId: user.id, quizId: quiz.id, completedAt: null },
          include: attemptInclude,
        });
        return this.view(existing);
      }
      throw error;
    }
  }

  /** Checks one answer, locks it, and closes the attempt after the last question. */
  async answer(user: User, attemptId: string, input: { position: number; optionId: string }) {
    const head = await this.prisma.quizAttempt.findUnique({
      where: { id: attemptId },
      select: { userId: true, quiz: { select: { subChapterId: true } } },
    });
    if (!head || head.userId !== user.id)
      throw new ApiError(404, 'not_found', 'That attempt was not found.');
    const subChapterId = head.quiz.subChapterId;
    // Same lock as heartbeats: a rewatch reset cannot be overwritten by a playing tab.
    return this.progress.locked(user.id, subChapterId, () =>
      this.answerLocked(user, attemptId, subChapterId, input),
    );
  }

  private async answerLocked(
    user: User,
    attemptId: string,
    subChapterId: string,
    input: { position: number; optionId: string },
  ) {
    const now = new Date(this.clock.now());
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "QuizAttempt" WHERE id = ${attemptId}::uuid FOR UPDATE`;
      const attempt = await tx.quizAttempt.findUnique({
        where: { id: attemptId },
        include: attemptInclude,
      });
      if (!attempt || attempt.userId !== user.id)
        throw new ApiError(404, 'not_found', 'That attempt was not found.');
      if (attempt.completedAt)
        throw ApiError.conflict('attempt_closed', 'This attempt is finished.');
      const row = attempt.answers.find((a) => a.position === input.position);
      if (!row)
        throw ApiError.badRequest('invalid_question', 'That question is not part of this attempt.');
      if (row.answeredAt) throw ApiError.conflict('already_answered', 'This answer is locked.');
      if (!row.optionOrder.includes(input.optionId)) {
        throw ApiError.badRequest('invalid_option', 'Choose one of the options shown.', {
          optionId: 'Choose one of the options shown.',
        });
      }
      const chosen = row.question.options.find((o) => o.id === input.optionId)!;
      const correct = row.question.options.find((o) => o.isCorrect)!;
      await tx.attemptAnswer.update({
        where: { id: row.id },
        data: { selectedOptionId: chosen.id, isCorrect: chosen.isCorrect, answeredAt: now },
      });

      const answered = attempt.answers.map((a) =>
        a.id === row.id ? { ...a, isCorrect: chosen.isCorrect } : a,
      );
      let summary: null | { correctCount: number; passed: boolean; rewatchRequired: boolean } =
        null;
      if (answered.every((a) => a.isCorrect !== null)) {
        summary = await this.finish(tx, attempt.id, user.id, subChapterId, answered, now);
      }
      return {
        position: row.position,
        isCorrect: chosen.isCorrect,
        correctOptionId: correct.id,
        // The explanation is shown when the answer is wrong (SPEC §2.6).
        explanation: chosen.isCorrect ? null : row.question.explanation,
        attempt: summary,
      };
    });
    // The watched record was reset in Postgres; drop the Redis working copy too.
    if (result.attempt?.rewatchRequired) await this.progress.dropWorking(user.id, subChapterId);
    if (result.attempt)
      await this.afterAttempt(user.id, attemptId, subChapterId, result.attempt.passed);
    return result;
  }

  /**
   * After an attempt closes: a first attempt changes the leaderboard (SPEC §2.7); a pass may
   * finish the course and issue the certificate (§2.10). Neither may fail the answer itself.
   */
  private async afterAttempt(
    userId: string,
    attemptId: string,
    subChapterId: string,
    passed: boolean,
  ) {
    try {
      const [attempt, sub] = await Promise.all([
        this.prisma.quizAttempt.findUniqueOrThrow({
          where: { id: attemptId },
          select: { isFirstAttempt: true },
        }),
        this.prisma.subChapter.findUniqueOrThrow({
          where: { id: subChapterId },
          select: { chapter: { select: { courseId: true } } },
        }),
      ]);
      const courseId = sub.chapter.courseId;
      if (attempt.isFirstAttempt) await this.leaderboard.refresh(courseId);
      if (passed) await this.certificates.checkAndIssue(userId, courseId);
    } catch (error) {
      this.logger.error(
        'After-attempt update failed: ' + (error instanceof Error ? error.message : String(error)),
      );
    }
  }

  private async finish(
    tx: Prisma.TransactionClient,
    attemptId: string,
    userId: string,
    subChapterId: string,
    answers: { isCorrect: boolean | null }[],
    now: Date,
  ) {
    const correctCount = answers.filter((a) => a.isCorrect).length;
    const passed = isQuizPassed(correctCount);
    await tx.quizAttempt.update({
      where: { id: attemptId },
      data: { correctCount, passed, completedAt: now },
    });
    const lp = await tx.lessonProgress.findUniqueOrThrow({
      where: { userId_subChapterId: { userId, subChapterId } },
    });
    if (passed) {
      await tx.lessonProgress.update({
        where: { id: lp.id },
        data: {
          quizPassedAt: now,
          consecutiveQuizFailures: 0,
          completedAt: lp.videoCompletedAt ? now : null,
        },
      });
      return { correctCount, passed, rewatchRequired: false };
    }
    const limit = Number(
      await this.settings.get<number>(
        'quiz.failuresBeforeRewatch',
        SETTING_DEFAULTS['quiz.failuresBeforeRewatch'],
      ),
    );
    const next = afterFailure(lp.consecutiveQuizFailures, limit);
    await tx.lessonProgress.update({
      where: { id: lp.id },
      data: {
        consecutiveQuizFailures: next.failures,
        rewatchRequired: next.rewatchRequired,
        // A rewatch is measured afresh: the earlier watched record no longer counts.
        ...(next.rewatchRequired
          ? { watchedSegments: [], watchedSeconds: 0, elapsedSeconds: 0 }
          : {}),
      },
    });
    return { correctCount, passed, rewatchRequired: next.rewatchRequired };
  }

  /** What the browser may see: options in the drawn order, answers only once given. */
  private view(attempt: AttemptWithAnswers) {
    return {
      id: attempt.id,
      attemptNumber: attempt.attemptNumber,
      completed: Boolean(attempt.completedAt),
      questions: attempt.answers.map((a) => {
        const byId = new Map(a.question.options.map((o) => [o.id, o]));
        const correct = a.question.options.find((o) => o.isCorrect);
        return {
          position: a.position,
          prompt: a.question.prompt,
          options: a.optionOrder.map((id) => ({ id, text: byId.get(id)?.text ?? '' })),
          answer: a.answeredAt
            ? {
                selectedOptionId: a.selectedOptionId,
                isCorrect: a.isCorrect,
                correctOptionId: correct?.id ?? null,
                explanation: a.isCorrect ? null : a.question.explanation,
              }
            : null,
        };
      }),
    };
  }
}
