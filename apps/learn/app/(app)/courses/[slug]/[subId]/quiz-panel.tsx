'use client';

import { Alert, Button } from '@codeforge/ui';
import { api, ApiRequestError } from '@codeforge/ui/api';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

interface Question {
  position: number;
  prompt: string;
  options: { id: string; text: string }[];
  answer: {
    selectedOptionId: string | null;
    isCorrect: boolean | null;
    correctOptionId: string | null;
    explanation: string | null;
  } | null;
}
interface Attempt {
  id: string;
  attemptNumber: number;
  completed: boolean;
  questions: Question[];
}
interface AnswerReply {
  position: number;
  isCorrect: boolean;
  correctOptionId: string;
  explanation: string | null;
  attempt: { correctCount: number; passed: boolean; rewatchRequired: boolean } | null;
}

export interface QuizInfo {
  passed: boolean;
  canStart: boolean;
  blockedReason: 'video_incomplete' | 'rewatch_required' | null;
  consecutiveFailures: number;
  failuresBeforeRewatch: number;
  openAttemptId: string | null;
  attempts: {
    attemptNumber: number;
    correctCount: number;
    passed: boolean | null;
    completedAt: string;
  }[];
}

const LETTERS = ['A', 'B', 'C', 'D'];

/**
 * The test after the lecture (SPEC §2.6): 3 questions drawn by the server from 6, answered one at
 * a time. The server checks each answer and locks it; the correct option and explanation are
 * shown only after a wrong answer.
 */
export function QuizPanel({
  subChapterId,
  quiz,
  videoCompleted,
  next,
}: {
  subChapterId: string;
  quiz: QuizInfo;
  videoCompleted: boolean;
  next: { href: string; label: string } | null;
}) {
  const router = useRouter();
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnswerReply['attempt']>(null);

  const start = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setAttempt(await api<Attempt>(`/learn/sub-chapters/${subChapterId}/quiz`, { body: {} }));
      setSelected(null);
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.body.message : 'The test could not be started.');
    } finally {
      setBusy(false);
    }
  };

  const current = attempt?.questions.find((q) => !q.answer) ?? null;
  const lastAnswered = attempt
    ? ([...attempt.questions].reverse().find((q) => q.answer) ?? null)
    : null;

  const submit = async () => {
    if (!attempt || !current || !selected) return;
    setBusy(true);
    setError(null);
    try {
      const reply = await api<AnswerReply>(`/learn/quiz-attempts/${attempt.id}/answers`, {
        body: { position: current.position, optionId: selected },
      });
      setAttempt({
        ...attempt,
        completed: Boolean(reply.attempt),
        questions: attempt.questions.map((q) =>
          q.position === reply.position
            ? {
                ...q,
                answer: {
                  selectedOptionId: selected,
                  isCorrect: reply.isCorrect,
                  correctOptionId: reply.correctOptionId,
                  explanation: reply.explanation,
                },
              }
            : q,
        ),
      });
      setSelected(null);
      if (reply.attempt) {
        setResult(reply.attempt);
        router.refresh();
      }
    } catch (e) {
      setError(
        e instanceof ApiRequestError
          ? e.body.message
          : 'Your answer could not be saved. Try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  // ---- Not started ----------------------------------------------------------
  if (!attempt) {
    if (quiz.passed) {
      const best = quiz.attempts.find((a) => a.passed);
      return (
        <div className="flex flex-col gap-3">
          <Alert tone="success" title="Test passed">
            {best ? `${best.correctCount} of 3 on attempt ${best.attemptNumber}.` : null} The next
            sub-chapter is open.
          </Alert>
          {next ? (
            <Button
              asChild
              className="h-auto max-w-full self-start py-2 text-left whitespace-normal"
            >
              <Link href={next.href}>Continue to {next.label}</Link>
            </Button>
          ) : null}
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-4">
        <p className="max-w-reading text-sm text-ink-muted">
          Three questions drawn at random from this sub-chapter&apos;s six. Answer at least two
          correctly to open the next sub-chapter. Each answer is final once submitted.
          {quiz.failuresBeforeRewatch > 0
            ? ` After ${quiz.failuresBeforeRewatch} unsuccessful attempts in a row, you watch the lecture again before retrying.`
            : ''}
        </p>
        {quiz.blockedReason === 'rewatch_required' ? (
          <Alert tone="warning" title="Watch the lecture again">
            You have not passed {quiz.consecutiveFailures} attempts in a row. Watch the lecture
            through once more; the test reopens when you finish.
          </Alert>
        ) : !videoCompleted ? (
          <p className="text-sm text-ink-subtle">
            The test opens when you have watched the lecture.
          </p>
        ) : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        <Button
          className="self-start"
          onClick={() => void start()}
          loading={busy}
          disabled={!videoCompleted || quiz.blockedReason === 'rewatch_required'}
        >
          {quiz.openAttemptId
            ? 'Resume the test'
            : quiz.attempts.length
              ? 'Take the test again'
              : 'Take the test'}
        </Button>
        {quiz.attempts.length ? (
          <ul className="flex flex-col gap-1 text-sm text-ink-muted">
            {quiz.attempts.map((a) => (
              <li key={a.attemptNumber}>
                Attempt {a.attemptNumber}: <span className="figures">{a.correctCount} of 3</span>
                {a.passed ? ' — passed' : ''}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  }

  // ---- Finished -------------------------------------------------------------
  if (attempt.completed && result) {
    return (
      <div className="flex flex-col gap-4">
        <Review attempt={attempt} />
        <Alert
          tone={result.passed ? 'success' : 'warning'}
          title={`${result.correctCount} of 3 — ${result.passed ? 'passed' : 'not passed'}`}
        >
          {result.passed
            ? 'The next sub-chapter is open.'
            : result.rewatchRequired
              ? 'Watch the lecture again before your next attempt.'
              : 'You need at least 2 correct. The next attempt draws a fresh set of questions.'}
        </Alert>
        {result.passed && next ? (
          <Button asChild className="h-auto max-w-full self-start py-2 text-left whitespace-normal">
            <Link href={next.href}>Continue to {next.label}</Link>
          </Button>
        ) : !result.passed && !result.rewatchRequired ? (
          <Button
            variant="secondary"
            className="self-start"
            loading={busy}
            onClick={() => void start()}
          >
            Try again with new questions
          </Button>
        ) : null}
      </div>
    );
  }

  // ---- In progress ----------------------------------------------------------
  return (
    <div className="flex flex-col gap-6">
      <Review attempt={attempt} />
      {current ? (
        <fieldset className="flex flex-col gap-3" disabled={busy}>
          <legend className="mb-2 flex flex-col gap-1">
            <span className="eyebrow">
              Question {current.position} of {attempt.questions.length}
            </span>
            <span className="max-w-reading text-base text-ink">{current.prompt}</span>
          </legend>
          {current.options.map((o, i) => (
            <label
              key={o.id}
              className={`flex cursor-pointer items-start gap-3 rounded-sm border px-4 py-3 text-sm transition-colors duration-150 ${
                selected === o.id
                  ? 'border-primary bg-primary/5'
                  : 'border-rule hover:border-rule-strong'
              }`}
            >
              <input
                type="radio"
                name={`q-${current.position}`}
                value={o.id}
                checked={selected === o.id}
                onChange={() => setSelected(o.id)}
                className="mt-0.5 accent-[var(--color-primary)]"
              />
              <span className="figures w-4 shrink-0 text-ink-subtle">{LETTERS[i]}</span>
              <span>{o.text}</span>
            </label>
          ))}
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Button
            className="self-start"
            onClick={() => void submit()}
            loading={busy}
            disabled={!selected}
          >
            Submit answer
          </Button>
          {lastAnswered ? null : (
            <p className="text-xs text-ink-subtle">
              Your answer is checked and locked when you submit.
            </p>
          )}
        </fieldset>
      ) : null}
    </div>
  );
}

/** Answered questions, with the correct option and explanation after a wrong answer. */
function Review({ attempt }: { attempt: Attempt }) {
  const answered = attempt.questions.filter((q) => q.answer);
  if (!answered.length) return null;
  return (
    <ol className="flex flex-col border-t border-rule">
      {answered.map((q) => {
        const a = q.answer!;
        const chosen = q.options.find((o) => o.id === a.selectedOptionId);
        const right = q.options.find((o) => o.id === a.correctOptionId);
        return (
          <li key={q.position} className="flex flex-col gap-2 border-b border-rule py-4">
            <span className="text-sm">
              <span className="figures mr-2 text-ink-subtle">{q.position}.</span>
              {q.prompt}
            </span>
            <span className={`text-sm font-medium ${a.isCorrect ? 'text-success' : 'text-error'}`}>
              {a.isCorrect ? 'Correct' : 'Incorrect'} — your answer: {chosen?.text}
            </span>
            {!a.isCorrect && right ? (
              <span className="text-sm">
                Correct answer: <span className="font-medium">{right.text}</span>
              </span>
            ) : null}
            {!a.isCorrect && a.explanation ? (
              <p className="max-w-reading border-l-2 border-rule pl-3 text-sm text-ink-muted">
                {a.explanation}
              </p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
