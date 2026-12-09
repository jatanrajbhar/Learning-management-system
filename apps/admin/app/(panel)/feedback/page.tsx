'use client';

import {
  Badge,
  Button,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
} from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { FEEDBACK_CATEGORY_LABELS } from '@codeforge/validation';
import { useState } from 'react';
import { useCan } from '@/components/admin-context';
import { PageTitle } from '@/components/admin-shell';
import { LoadError, Loading, StatusBadge } from '@/components/common';
import { fmtDate } from '@/lib/can';
import { useAction, useApi } from '@/lib/query';

interface Row {
  id: string;
  category: keyof typeof FEEDBACK_CATEGORY_LABELS;
  rating: number;
  message: string;
  status: 'NEW' | 'REVIEWED';
  adminNote: string | null;
  student: { fullName: string; email: string };
  course: { title: string } | null;
  createdAt: string;
}
interface ListResponse {
  feedback: Row[];
  page: number;
  pageSize: number;
  total: number;
  counts: Record<string, number>;
  averageRating: number | null;
}

export default function FeedbackPage() {
  const canWrite = useCan('feedback.write');
  const [status, setStatus] = useState('NEW');
  const [page, setPage] = useState(1);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const { data, error, isLoading } = useApi<ListResponse>(
    `/admin/feedback?status=${status}&page=${page}`,
  );
  const review = useAction(
    (v: { id: string; status: 'NEW' | 'REVIEWED'; adminNote?: string }) =>
      api(`/admin/feedback/${v.id}`, {
        method: 'PATCH',
        body: { status: v.status, adminNote: v.adminNote },
      }),
    { invalidate: ['/admin/feedback'], success: 'Updated.' },
  );
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageTitle eyebrow="Students" title="Student feedback">
        What students say about the courses, the teaching, live classes and the platform. A note you
        add when marking feedback reviewed is shown to the student as the academy&rsquo;s reply.
        {data?.averageRating ? (
          <span className="figures ml-1">Average rating: {data.averageRating.toFixed(1)} / 5.</span>
        ) : null}
      </PageTitle>

      <Tabs
        value={status}
        onValueChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
        className="mb-4"
      >
        <TabsList>
          {(['NEW', 'REVIEWED', 'ALL'] as const).map((s) => (
            <TabsTrigger key={s} value={s}>
              {s === 'ALL' ? 'All' : s === 'NEW' ? 'New' : 'Reviewed'}
              {s !== 'ALL' && data?.counts[s] ? (
                <span className="figures ml-1.5 text-ink-subtle">{data.counts[s]}</span>
              ) : null}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : !data?.feedback.length ? (
        <EmptyState title="No feedback here" description="Feedback students send will appear here." />
      ) : (
        <>
          <Table label="Student feedback" density="compact">
            <TableHeader>
              <TableRow>
                <TableHead>Received</TableHead>
                <TableHead>Student</TableHead>
                <TableHead>Feedback</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.feedback.map((f) => (
                <TableRow key={f.id}>
                  <TableCell className="whitespace-nowrap align-top text-sm">{fmtDate(f.createdAt)}</TableCell>
                  <TableCell className="align-top">
                    {f.student.fullName}
                    <span className="block text-xs text-ink-subtle">{f.student.email}</span>
                  </TableCell>
                  <TableCell className="max-w-xl">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Badge tone="neutral">{FEEDBACK_CATEGORY_LABELS[f.category]}</Badge>
                      {f.course ? <span className="text-ink-subtle">{f.course.title}</span> : null}
                      <span className="text-accent-ink" aria-label={`Rated ${f.rating} out of 5`}>
                        {'★'.repeat(f.rating)}
                        <span className="text-rule-strong">{'★'.repeat(5 - f.rating)}</span>
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-sm">{f.message}</p>
                    {f.adminNote ? (
                      <p className="mt-2 rounded-sm bg-sunken px-3 py-2 text-sm">
                        <span className="font-medium">Reply shown to student: </span>
                        {f.adminNote}
                      </p>
                    ) : null}
                    {canWrite && f.status === 'NEW' ? (
                      <div className="mt-3 flex flex-col gap-2">
                        <Textarea
                          aria-label="Reply to the student (optional)"
                          rows={2}
                          placeholder="Optional reply, shown to the student"
                          value={notes[f.id] ?? ''}
                          onChange={(e) => setNotes((n) => ({ ...n, [f.id]: e.target.value }))}
                        />
                        <Button
                          size="sm"
                          variant="secondary"
                          className="self-start"
                          onClick={() =>
                            review.mutate({ id: f.id, status: 'REVIEWED', adminNote: notes[f.id]?.trim() || undefined })
                          }
                        >
                          Mark reviewed
                        </Button>
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell className="align-top">
                    <StatusBadge status={f.status} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {pages > 1 ? (
            <div className="mt-4 flex items-center gap-3 text-sm">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <span className="figures">
                Page {page} of {pages}
              </span>
              <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          ) : null}
        </>
      )}
    </>
  );
}
