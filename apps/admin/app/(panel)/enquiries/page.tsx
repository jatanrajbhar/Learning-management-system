'use client';

import {
  Button,
  EmptyState,
  Input,
  Select,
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

interface EnquiryRow {
  id: string;
  reference: string;
  name: string;
  email: string;
  subject: string;
  status: string;
  createdAt: string;
  assignedTo: { id: string; fullName: string } | null;
  replyCount: number;
}
interface ListResponse {
  enquiries: EnquiryRow[];
  page: number;
  pageSize: number;
  total: number;
  counts: Record<string, number>;
}

export default function EnquiriesPage() {
  const [status, setStatus] = useState('NEW');
  const [assigned, setAssigned] = useState('any');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const query = new URLSearchParams({
    status,
    assigned,
    page: String(page),
    ...(search ? { q: search } : {}),
  });
  const { data, error, isLoading } = useApi<ListResponse>(`/admin/enquiries?${query.toString()}`);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageTitle
        eyebrow="Public site"
        title="Enquiries"
        actions={
          <Button asChild variant="secondary">
            <a href={`/api/admin/enquiries/export?${query.toString()}`}>Export CSV</a>
          </Button>
        }
      >
        Questions sent from the “Ask a question” form. Replies are emailed from the panel and kept
        here.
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
            {(['NEW', 'REPLIED', 'CLOSED', 'ALL'] as const).map((s) => (
              <TabsTrigger key={s} value={s}>
                {s === 'ALL' ? 'All' : s.charAt(0) + s.slice(1).toLowerCase()}
                {s !== 'ALL' && data?.counts[s] ? (
                  <span className="figures ml-1.5 text-ink-subtle">{data.counts[s]}</span>
                ) : null}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(q.trim());
            setPage(1);
          }}
        >
          <Select
            aria-label="Assigned to"
            className="h-9 w-44"
            value={assigned}
            onValueChange={(v) => {
              setAssigned(v);
              setPage(1);
            }}
            options={[
              { value: 'any', label: 'Anyone' },
              { value: 'me', label: 'Assigned to me' },
              { value: 'unassigned', label: 'Unassigned' },
            ]}
          />
          <Input
            aria-label="Search enquiries"
            placeholder="Name, email or words"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="h-9 w-56"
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
      ) : !data?.enquiries.length ? (
        <EmptyState
          title="No enquiries here"
          description={
            search
              ? 'Nothing matches that search.'
              : 'New questions from the public site will appear here.'
          }
        />
      ) : (
        <>
          <Table label="Enquiries" density="compact">
            <TableHeader>
              <TableRow>
                <TableHead>Received</TableHead>
                <TableHead>From</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead>Assigned</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.enquiries.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="whitespace-nowrap text-sm">
                    {fmtDate(e.createdAt)}
                  </TableCell>
                  <TableCell>
                    {e.name}
                    <span className="block text-xs text-ink-subtle">{e.email}</span>
                  </TableCell>
                  <TableCell>
                    <Link
                      href={`/enquiries/${e.id}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {e.subject}
                    </Link>
                    <span className="figures block text-xs text-ink-subtle">{e.reference}</span>
                  </TableCell>
                  <TableCell className="text-sm">{e.assignedTo?.fullName ?? '—'}</TableCell>
                  <TableCell>
                    <StatusBadge status={e.status} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {pages > 1 ? (
            <div className="mt-4 flex items-center gap-3 text-sm">
              <Button
                size="sm"
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <span className="figures">
                Page {page} of {pages}
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={page >= pages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          ) : null}
        </>
      )}
    </>
  );
}
