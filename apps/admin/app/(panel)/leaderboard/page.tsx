'use client';

import {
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
import { api } from '@codeforge/ui/api';
import { useState } from 'react';
import { PageTitle } from '@/components/admin-shell';
import { useCan } from '@/components/admin-context';
import { ConfirmButton, LoadError, Loading } from '@/components/common';
import { fmtDate } from '@/lib/can';
import { useAction, useApi } from '@/lib/query';

const KEY = '/admin/leaderboard';

interface Board {
  period: string;
  total: number;
  builtAt: string;
  top: {
    rank: number;
    name: string;
    points: number;
    attempts: number;
    accuracy: number;
    completed: number;
    userId: string;
  }[];
  courseId: string;
  courses: { id: string; title: string }[];
  excluded: { id: string; fullName: string; email: string }[];
  people: { id: string; fullName: string; email: string }[];
}

/** Leaderboard (SPEC §2.7, §3): what students see, with exclusions and a manual rebuild. */
export default function LeaderboardPage() {
  const canWrite = useCan('students.write');
  const [courseId, setCourseId] = useState<string | null>(null);
  const [period, setPeriod] = useState('all');
  // Without a course the API shows the first one and lists the others.
  const { data, error, isLoading } = useApi<Board>(
    `${KEY}?period=${period}${courseId ? `&courseId=${courseId}` : ''}`,
  );
  const people = new Map((data?.people ?? []).map((p) => [p.id, p]));

  const rebuild = useAction(() => api(`${KEY}/rebuild`, { method: 'POST' }), {
    invalidate: [KEY],
    success: 'Leaderboards rebuilt from the database.',
  });
  const setExcluded = useAction(
    ({ id, excluded }: { id: string; excluded: boolean }) =>
      api(`/admin/students/${id}/leaderboard-exclusion`, { body: { excluded } }),
    {
      invalidate: [KEY],
      success: (out) =>
        (out as { excluded: boolean }).excluded
          ? 'Removed from the leaderboard.'
          : 'Shown on the leaderboard again.',
    },
  );

  return (
    <>
      <PageTitle
        eyebrow="Students"
        title="Leaderboard"
        actions={
          <span className="flex flex-wrap gap-2">
            <Button asChild variant="secondary">
              <a
                href={`/api${KEY}/export?period=${period}${data?.courseId ? `&courseId=${data.courseId}` : ''}`}
              >
                Export CSV
              </a>
            </Button>
            {canWrite ? (
              <Button
                variant="secondary"
                loading={rebuild.isPending}
                onClick={() => rebuild.mutate(undefined)}
              >
                Rebuild now
              </Button>
            ) : null}
          </span>
        }
      >
        Points come from first attempts only. The board is refreshed after every first attempt and
        rebuilt from the database each night at 02:30 IST. Test accounts are never shown.
      </PageTitle>

      <div className="mb-6 grid gap-3 sm:grid-cols-[1fr_12rem]">
        <Field label="Course">
          <Select
            value={data?.courseId ?? ''}
            onValueChange={setCourseId}
            options={(data?.courses ?? []).map((c) => ({ value: c.id, label: c.title }))}
          />
        </Field>
        <Field label="Period">
          <Select
            value={period}
            onValueChange={setPeriod}
            options={[
              { value: 'all', label: 'All time' },
              { value: 'month', label: 'This month (IST)' },
            ]}
          />
        </Field>
      </div>

      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : !data?.top.length ? (
        <EmptyState
          title="No ranked students"
          description="Students appear after their first test attempt in this course."
        />
      ) : (
        <>
          <p className="mb-3 text-xs text-ink-subtle">
            {data.total} ranked · built {fmtDate(data.builtAt)} · showing the top {data.top.length}
          </p>
          <Table label="Leaderboard" density="compact">
            <TableHeader>
              <TableRow>
                <TableHead numeric>Rank</TableHead>
                <TableHead>Student</TableHead>
                <TableHead numeric>Points</TableHead>
                <TableHead numeric>Accuracy</TableHead>
                <TableHead numeric>Sub-chapters</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.top.map((r) => {
                const p = people.get(r.userId);
                return (
                  <TableRow key={r.userId}>
                    <TableCell numeric>{r.rank}</TableCell>
                    <TableCell className="text-sm">
                      {r.name}
                      {p ? (
                        <span className="block text-xs text-ink-subtle">
                          {p.fullName} · {p.email}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell numeric>
                      {r.points}
                      <span className="text-ink-subtle">/{r.attempts * 3}</span>
                    </TableCell>
                    <TableCell numeric>{r.accuracy}%</TableCell>
                    <TableCell numeric>{r.completed}</TableCell>
                    <TableCell className="text-right">
                      {canWrite ? (
                        <ConfirmButton
                          label="Exclude"
                          variant="ghost"
                          title={`Remove ${p?.fullName ?? r.name} from leaderboards?`}
                          description="They keep their progress and certificates; they are simply not ranked or shown, in any course."
                          confirmLabel="Exclude"
                          onConfirm={() =>
                            setExcluded.mutateAsync({ id: r.userId, excluded: true })
                          }
                        />
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </>
      )}

      {data?.excluded.length ? (
        <section className="mt-10 flex flex-col gap-3">
          <h2 className="font-sans text-sm font-semibold">Excluded students</h2>
          <ul className="flex max-w-2xl flex-col border-t border-rule">
            {data.excluded.map((u) => (
              <li
                key={u.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-rule py-2 text-sm"
              >
                <span>
                  {u.fullName} <span className="text-ink-subtle">{u.email}</span>
                </span>
                {canWrite ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setExcluded.mutate({ id: u.id, excluded: false })}
                  >
                    Include again
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
