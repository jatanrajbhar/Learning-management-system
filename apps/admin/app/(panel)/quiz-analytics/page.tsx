'use client';

import {
  Badge,
  Button,
  EmptyState,
  Field,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@codeforge/ui';
import { useState } from 'react';
import { PageTitle } from '@/components/admin-shell';
import { LoadError, Loading } from '@/components/common';
import { useApi } from '@/lib/query';

interface QuizAnalytics {
  course: { id: string; title: string };
  courses: { id: string; title: string }[];
  minAnswers: number;
  subChapters: {
    id: string;
    label: string;
    title: string;
    published: boolean;
    students: number;
    attempts: number;
    passRate: number | null;
    firstAttemptPassRate: number | null;
    averageScore: number | null;
    attemptsPerStudent: number | null;
  }[];
  hardest: {
    questionId: string;
    label: string;
    subChapterTitle: string;
    prompt: string;
    archived: boolean;
    correctOption: string;
    answered: number;
    wrong: number;
    wrongPercent: number;
    commonWrongOption: { text: string; count: number } | null;
  }[];
}

const pct = (v: number | null) => (v === null ? '—' : `${v}%`);

/** Quiz analytics (SPEC §3): pass rate per sub-chapter and the hardest questions. */
export default function QuizAnalyticsPage() {
  const [courseId, setCourseId] = useState<string | null>(null);
  const [minAnswers, setMinAnswers] = useState('5');
  const query = new URLSearchParams({ minAnswers, ...(courseId ? { courseId } : {}) }).toString();
  const { data, error, isLoading } = useApi<QuizAnalytics>(`/admin/analytics/quizzes?${query}`);

  return (
    <>
      <PageTitle eyebrow="Courses" title="Quiz analytics">
        Pass rates for each sub-chapter&apos;s test, and the questions students most often get
        wrong. A question with a high wrong rate may be unclear, or the lecture may need a better
        explanation. Test accounts are left out.
      </PageTitle>

      <div className="mb-8 grid gap-3 sm:grid-cols-[1fr_14rem]">
        <Field label="Course">
          <Select
            value={data?.course.id ?? ''}
            onValueChange={setCourseId}
            options={(data?.courses ?? []).map((c) => ({ value: c.id, label: c.title }))}
          />
        </Field>
        <Field label="Hardest questions" hint="Leave out questions answered fewer times than this.">
          <Select
            value={minAnswers}
            onValueChange={setMinAnswers}
            options={['1', '5', '10', '20', '50'].map((v) => ({
              value: v,
              label: `Answered at least ${v}×`,
            }))}
          />
        </Field>
      </div>

      {isLoading ? (
        <Loading />
      ) : error || !data ? (
        <LoadError error={error} />
      ) : (
        <div className="flex flex-col gap-12">
          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-sans text-base font-semibold">Pass rate by sub-chapter</h2>
              <Button asChild size="sm" variant="secondary">
                <a href={`/api/admin/analytics/quizzes/sub-chapters.csv?${query}`}>Export CSV</a>
              </Button>
            </div>
            {data.subChapters.length ? (
              <Table label="Pass rate by sub-chapter" density="compact">
                <TableHeader>
                  <TableRow>
                    <TableHead>Sub-chapter</TableHead>
                    <TableHead numeric>Students</TableHead>
                    <TableHead numeric>Attempts</TableHead>
                    <TableHead numeric>First-attempt pass rate</TableHead>
                    <TableHead numeric>Pass rate (all attempts)</TableHead>
                    <TableHead numeric>Average score</TableHead>
                    <TableHead numeric>Attempts per student</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.subChapters.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="text-sm">
                        <span className="figures mr-2 text-ink-subtle">{s.label}</span>
                        {s.title}
                        {!s.published ? (
                          <Badge tone="neutral" className="ml-2">
                            Draft
                          </Badge>
                        ) : null}
                      </TableCell>
                      <TableCell numeric>{s.students}</TableCell>
                      <TableCell numeric>{s.attempts}</TableCell>
                      <TableCell numeric>{pct(s.firstAttemptPassRate)}</TableCell>
                      <TableCell numeric>{pct(s.passRate)}</TableCell>
                      <TableCell numeric>
                        {s.averageScore === null ? '—' : `${s.averageScore}/3`}
                      </TableCell>
                      <TableCell numeric>{s.attemptsPerStudent ?? '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <EmptyState
                title="No tests in this course yet"
                description="Add tests to sub-chapters under Courses."
              />
            )}
          </section>

          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-sans text-base font-semibold">Hardest questions</h2>
              <Button asChild size="sm" variant="secondary">
                <a href={`/api/admin/analytics/quizzes/questions.csv?${query}`}>
                  Export every question
                </a>
              </Button>
            </div>
            {data.hardest.length ? (
              <Table label="Hardest questions" density="compact">
                <TableHeader>
                  <TableRow>
                    <TableHead numeric>#</TableHead>
                    <TableHead>Question</TableHead>
                    <TableHead numeric>Answered</TableHead>
                    <TableHead numeric>Wrong</TableHead>
                    <TableHead>Most chosen wrong answer</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.hardest.map((q, i) => (
                    <TableRow key={q.questionId}>
                      <TableCell numeric>{i + 1}</TableCell>
                      <TableCell className="max-w-xl text-sm">
                        <span className="figures mr-2 text-ink-subtle">{q.label}</span>
                        {q.prompt}
                        {q.archived ? (
                          <Badge tone="neutral" className="ml-2">
                            Archived
                          </Badge>
                        ) : null}
                        <span className="block text-xs text-ink-subtle">
                          Correct: {q.correctOption}
                        </span>
                      </TableCell>
                      <TableCell numeric>{q.answered}</TableCell>
                      <TableCell numeric>
                        <span className="font-medium">{q.wrongPercent}%</span>
                        <span className="block text-xs text-ink-subtle">{q.wrong} wrong</span>
                      </TableCell>
                      <TableCell className="max-w-xs text-sm">
                        {q.commonWrongOption ? (
                          <>
                            {q.commonWrongOption.text}
                            <span className="block text-xs text-ink-subtle">
                              chosen {q.commonWrongOption.count}×
                            </span>
                          </>
                        ) : (
                          <span className="text-ink-subtle">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <EmptyState
                title="Not enough answers yet"
                description={`No question has been answered ${data.minAnswers} times or more. Lower the minimum to see early figures.`}
              />
            )}
          </section>
        </div>
      )}
    </>
  );
}
