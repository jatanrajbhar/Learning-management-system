'use client';

import { Alert, Badge, Button, cn, Field, Input, Textarea } from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { QUIZ, quizSaveSchema } from '@codeforge/validation';
import { useState } from 'react';
import { Panel } from '@/components/admin-shell';
import { ConfirmButton, serverFieldErrors, StatusBadge } from '@/components/common';
import { useAction } from '@/lib/query';
import type { QuizQuestion, SubChapterDetail } from './types';

interface DraftOption {
  id?: string;
  text: string;
  isCorrect: boolean;
}
interface DraftQuestion {
  key: string;
  id?: string;
  prompt: string;
  explanation: string;
  options: DraftOption[];
  attemptCount: number;
}

let counter = 0;
const newKey = () => `new-${++counter}`;

function fromServer(q: QuizQuestion): DraftQuestion {
  return {
    key: q.id,
    id: q.id,
    prompt: q.prompt,
    explanation: q.explanation ?? '',
    attemptCount: q.attemptCount,
    options: q.options.map((o) => ({ id: o.id, text: o.text, isCorrect: o.isCorrect })),
  };
}

function blankQuestion(): DraftQuestion {
  return {
    key: newKey(),
    prompt: '',
    explanation: '',
    attemptCount: 0,
    options: Array.from({ length: QUIZ.OPTIONS_PER_QUESTION }, (_, i) => ({
      text: '',
      isCorrect: i === 0,
    })),
  };
}

/** The six-question pool for a sub-chapter (SPEC §2.6). */
export function QuizBuilder({
  sub,
  path,
  canWrite,
}: {
  sub: SubChapterDetail;
  path: string;
  canWrite: boolean;
}) {
  const serverQuestions = sub.quiz?.questions ?? [];
  const [questions, setQuestions] = useState<DraftQuestion[]>(() =>
    serverQuestions.map(fromServer),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const status = sub.quiz?.status ?? 'DRAFT';

  const save = useAction(
    (payload: unknown) =>
      api<{ questions: QuizQuestion[] }>(`${path}/quiz`, { method: 'PUT', body: payload }),
    { invalidate: [path, '/admin/courses/'], success: 'Quiz saved.', silentError: true },
  );
  const setStatus = useAction(
    (next: 'DRAFT' | 'PUBLISHED') => api(`${path}/quiz/status`, { body: { status: next } }),
    {
      invalidate: [path, '/admin/courses/'],
      success: (out) =>
        (out as { status: string }).status === 'PUBLISHED'
          ? 'Quiz published.'
          : 'Quiz unpublished.',
    },
  );

  const update = (key: string, patch: (q: DraftQuestion) => DraftQuestion) => {
    setQuestions((qs) => qs.map((q) => (q.key === key ? patch(q) : q)));
    setDirty(true);
  };

  const payload = () => ({
    questions: questions.map((q) => ({
      ...(q.id ? { id: q.id } : {}),
      prompt: q.prompt,
      explanation: q.explanation,
      options: q.options.map((o) => ({
        ...(o.id ? { id: o.id } : {}),
        text: o.text,
        isCorrect: o.isCorrect,
      })),
    })),
  });

  async function onSave() {
    setFormError(null);
    const parsed = quizSaveSchema.safeParse(payload());
    if (!parsed.success) {
      const map: Record<string, string> = {};
      for (const issue of parsed.error.issues) map[issue.path.join('.')] ??= issue.message;
      setErrors(map);
      setFormError('Please correct the highlighted questions.');
      return;
    }
    setErrors({});
    try {
      const saved = await save.mutateAsync(payload());
      setQuestions(saved.questions.map(fromServer));
      setDirty(false);
    } catch (error) {
      const { message, fields } = serverFieldErrors(error);
      setErrors(fields);
      setFormError(message);
    }
  }

  const complete = questions.length === QUIZ.POOL_SIZE;

  return (
    <Panel
      title="Test after the video"
      description={`Write exactly ${QUIZ.POOL_SIZE} questions with ${QUIZ.OPTIONS_PER_QUESTION} options each. Students get ${QUIZ.QUESTIONS_PER_ATTEMPT} at random and need ${QUIZ.PASS_MARK} right to continue; a wrong answer shows the correct option and your explanation.`}
      actions={
        <span className="flex items-center gap-2">
          <StatusBadge status={status} />
          <Badge mono>
            {questions.length}/{QUIZ.POOL_SIZE}
          </Badge>
        </span>
      }
    >
      {formError ? <Alert tone="error">{formError}</Alert> : null}

      <ol className="flex flex-col gap-6">
        {questions.map((q, qi) => {
          const err = (field: string) => errors[`questions.${qi}.${field}`];
          return (
            <li key={q.key} className="flex flex-col gap-3 border-t border-rule pt-4">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="font-sans text-sm font-semibold tracking-normal">
                  Question <span className="figures">{qi + 1}</span>
                </h3>
                {canWrite ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setQuestions((qs) => qs.filter((x) => x.key !== q.key));
                      setDirty(true);
                    }}
                  >
                    Remove
                  </Button>
                ) : null}
              </div>
              {q.attemptCount > 0 ? (
                <p className="text-xs text-ink-subtle">
                  Answered {q.attemptCount} times. Changing an option or the correct answer saves a
                  new version and keeps past results as they were; rewording the question edits it
                  in place.
                </p>
              ) : null}
              <Field label="Question" error={err('prompt')}>
                <Textarea
                  rows={2}
                  value={q.prompt}
                  disabled={!canWrite}
                  onChange={(e) => update(q.key, (x) => ({ ...x, prompt: e.target.value }))}
                />
              </Field>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-medium">
                  Options — select the correct one
                </legend>
                {q.options.map((o, oi) => (
                  <div
                    key={oi}
                    className={cn(
                      'flex items-center gap-3 rounded-sm border border-transparent px-2 py-1',
                      o.isCorrect && 'border-success bg-success-tint',
                    )}
                  >
                    <input
                      type="radio"
                      name={`correct-${q.key}`}
                      aria-label={`Option ${String.fromCharCode(65 + oi)} is correct`}
                      checked={o.isCorrect}
                      disabled={!canWrite}
                      onChange={() =>
                        update(q.key, (x) => ({
                          ...x,
                          options: x.options.map((y, yi) => ({ ...y, isCorrect: yi === oi })),
                        }))
                      }
                      className="size-4 accent-[var(--color-primary)]"
                    />
                    <span className="figures w-4 text-sm text-ink-subtle">
                      {String.fromCharCode(65 + oi)}
                    </span>
                    <Input
                      aria-label={`Option ${String.fromCharCode(65 + oi)}`}
                      value={o.text}
                      disabled={!canWrite}
                      onChange={(e) =>
                        update(q.key, (x) => ({
                          ...x,
                          options: x.options.map((y, yi) =>
                            yi === oi ? { ...y, text: e.target.value } : y,
                          ),
                        }))
                      }
                      className="h-9"
                    />
                  </div>
                ))}
                {err('options') ? <p className="text-sm text-error">{err('options')}</p> : null}
              </fieldset>
              <Field
                label="Explanation (shown when a student answers wrongly)"
                error={err('explanation')}
              >
                <Textarea
                  rows={2}
                  value={q.explanation}
                  disabled={!canWrite}
                  onChange={(e) => update(q.key, (x) => ({ ...x, explanation: e.target.value }))}
                />
              </Field>
            </li>
          );
        })}
      </ol>

      {canWrite ? (
        <div className="flex flex-wrap items-center gap-3 border-t border-rule pt-4">
          <Button
            variant="secondary"
            disabled={questions.length >= QUIZ.POOL_SIZE}
            onClick={() => {
              setQuestions((qs) => [...qs, blankQuestion()]);
              setDirty(true);
            }}
          >
            Add question
          </Button>
          <Button onClick={onSave} loading={save.isPending} disabled={!dirty}>
            Save quiz
          </Button>
          {status === 'PUBLISHED' ? (
            <ConfirmButton
              label="Unpublish quiz"
              title="Unpublish this quiz?"
              description="Only possible while the sub-chapter is unpublished or optional, because students need the test to continue."
              confirmLabel="Unpublish"
              onConfirm={() => setStatus.mutateAsync('DRAFT')}
            />
          ) : (
            <Button
              variant="secondary"
              disabled={!complete || dirty}
              loading={setStatus.isPending}
              onClick={() => setStatus.mutate('PUBLISHED')}
            >
              Publish quiz
            </Button>
          )}
          <span className="text-sm text-ink-subtle">
            {dirty
              ? 'Unsaved changes.'
              : !complete
                ? `${QUIZ.POOL_SIZE - questions.length} more question${QUIZ.POOL_SIZE - questions.length === 1 ? '' : 's'} needed to publish.`
                : ''}
          </span>
        </div>
      ) : null}
    </Panel>
  );
}
