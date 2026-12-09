'use client';

import {
  Button,
  EmptyState,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@codeforge/ui';
import Link from 'next/link';
import { useState } from 'react';
import { PageTitle } from '@/components/admin-shell';
import { LoadError, Loading, StatusBadge } from '@/components/common';
import { fmtDate } from '@/lib/can';
import { useApi } from '@/lib/query';

interface Row {
  id: string;
  subject: string;
  status: 'OPEN' | 'ANSWERED' | 'RESOLVED';
  student: { fullName: string; email: string };
  course: string | null;
  lecture: string | null;
  replyCount: number;
  updatedAt: string;
}
interface ListResponse {
  doubts: Row[];
  page: number;
  pageSize: number;
  total: number;
  counts: Record<string, number>;
}

const TABS = [
  ['OPEN', 'Waiting'],
  ['ANSWERED', 'Answered'],
  ['RESOLVED', 'Resolved'],
  ['ALL', 'All'],
] as const;

export default function StudentQuestionsPage() {
  const [status, setStatus] = useState<string>('OPEN');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const query = new URLSearchParams({ status, page: String(page), ...(search ? { q: search } : {}) });
  const { data, error, isLoading } = useApi<ListResponse>(`/admin/doubts?${query.toString()}`);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageTitle eyebrow="Students" title="Student questions">
        Questions students ask from the “Ask faculty” page in their portal. Replies appear there
        straight away. The oldest unanswered question is listed first.
      </PageTitle>

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <Tabs
          value={status}
          onValueChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
        >
          <TabsList>
            {TABS.map(([value, label]) => (
              <TabsTrigger key={value} value={value}>
                {label}
                {value !== 'ALL' && data?.counts[value] ? (
                  <span className="figures ml-1.5 text-ink-subtle">{data.counts[value]}</span>
                ) : null}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(q.trim());
            setPage(1);
          }}
        >
          <Input
            aria-label="Search questions"
            placeholder="Student, email or words"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="h-9 w-64"
          />
          <Button type="submit" size="sm" variant="secondary">
            Search
          </Button>
        </form>
      </div>

      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : !data?.doubts.length ? (
        <EmptyState
          title={status === 'OPEN' ? 'No questions waiting' : 'No questions here'}
          description={search ? 'Nothing matches that search.' : 'Student questions will appear here.'}
        />
      ) : (
        <>
          <Table label="Student questions" density="compact">
            <TableHeader>
              <TableRow>
                <TableHead>Last activity</TableHead>
                <TableHead>Student</TableHead>
                <TableHead>Question</TableHead>
                <TableHead>Messages</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.doubts.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="whitespace-nowrap text-sm">{fmtDate(d.updatedAt)}</TableCell>
                  <TableCell>
                    {d.student.fullName}
                    <span className="block text-xs text-ink-subtle">{d.student.email}</span>
                  </TableCell>
                  <TableCell>
                    <Link href={`/doubts/${d.id}`} className="font-medium text-primary hover:underline">
                      {d.subject}
                    </Link>
                    {d.lecture || d.course ? (
                      <span className="block text-xs text-ink-subtle">{d.lecture ?? d.course}</span>
                    ) : null}
                  </TableCell>
                  <TableCell className="figures text-sm">{d.replyCount + 1}</TableCell>
                  <TableCell>
                    <StatusBadge status={d.status} />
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
