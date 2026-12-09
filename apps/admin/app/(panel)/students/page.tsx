'use client';

import {
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@codeforge/ui';
import Link from 'next/link';
import { useState } from 'react';
import { PageTitle } from '@/components/admin-shell';
import { LoadError, Loading, StatusBadge } from '@/components/common';
import { fmtDate, fmtDay } from '@/lib/can';
import { useApi } from '@/lib/query';

interface StudentRow {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  status: string;
  isTest: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  access: 'active' | 'expired' | 'none';
  courses: string[];
  accessUntil: string | null;
  completedSubChapters: number;
}
interface ListResponse {
  students: StudentRow[];
  total: number;
  pageSize: number;
}

const ACCESS_LABEL = {
  active: 'Subscribed',
  expired: 'Access ended',
  none: 'Not subscribed',
} as const;
const ACCESS_TONE = { active: 'success', expired: 'warning', none: 'neutral' } as const;

/** ADMIN → Students (SPEC §3): search, filter and export. */
export default function StudentsPage() {
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('any');
  const [access, setAccess] = useState('any');
  const [page, setPage] = useState(1);
  const filters = new URLSearchParams({
    ...(search ? { q: search } : {}),
    ...(status !== 'any' ? { status } : {}),
    ...(access !== 'any' ? { access } : {}),
  });
  const { data, error, isLoading } = useApi<ListResponse>(
    `/admin/students?${filters.toString()}&page=${page}`,
  );
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(1);
    };

  return (
    <>
      <PageTitle
        eyebrow="Students"
        title="Students"
        actions={
          <Button asChild variant="secondary">
            <a href={`/api/admin/students/export?${filters.toString()}`}>Export CSV</a>
          </Button>
        }
      >
        Every registered student. Open a student for their access, payments, progress, test answers
        and sign-ins.
      </PageTitle>

      <form
        className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr]"
        onSubmit={(e) => {
          e.preventDefault();
          reset(setSearch)(q.trim());
        }}
      >
        <Field label="Search" hint="Name, email, mobile number or referral code.">
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onBlur={() => reset(setSearch)(q.trim())}
          />
        </Field>
        <Field label="Access">
          <Select
            value={access}
            onValueChange={reset(setAccess)}
            options={[
              { value: 'any', label: 'Anyone' },
              { value: 'active', label: 'Subscribed now' },
              { value: 'expired', label: 'Access ended' },
              { value: 'none', label: 'Never subscribed' },
            ]}
          />
        </Field>
        <Field label="Account">
          <Select
            value={status}
            onValueChange={reset(setStatus)}
            options={[
              { value: 'any', label: 'Any' },
              { value: 'ACTIVE', label: 'Active' },
              { value: 'BLOCKED', label: 'Blocked' },
            ]}
          />
        </Field>
        <button type="submit" className="sr-only">
          Search
        </button>
      </form>

      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : !data?.students.length ? (
        <EmptyState
          title="No students match"
          description="Change the filters, or clear the search."
        />
      ) : (
        <>
          <p className="mb-3 text-xs text-ink-subtle">
            {data.total} {data.total === 1 ? 'student' : 'students'}
          </p>
          <Table label="Students" density="compact">
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Access</TableHead>
                <TableHead numeric>Sub-chapters done</TableHead>
                <TableHead>Registered</TableHead>
                <TableHead>Last sign-in</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.students.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="text-sm">
                    <Link
                      href={`/students/${s.id}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {s.fullName}
                    </Link>
                    {s.status !== 'ACTIVE' ? (
                      <span className="ml-2">
                        <StatusBadge status={s.status} />
                      </span>
                    ) : null}
                    {s.isTest ? (
                      <Badge tone="neutral" className="ml-2">
                        Test
                      </Badge>
                    ) : null}
                    <span className="block text-xs text-ink-subtle">
                      {s.email} · <span className="figures">{s.mobile}</span>
                    </span>
                  </TableCell>
                  <TableCell className="text-sm">
                    <Badge tone={ACCESS_TONE[s.access]}>{ACCESS_LABEL[s.access]}</Badge>
                    {s.accessUntil && s.access !== 'none' ? (
                      <span className="mt-1 block text-xs text-ink-subtle">
                        {s.access === 'active' ? 'until' : 'ended'} {fmtDay(s.accessUntil)}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell numeric>{s.completedSubChapters}</TableCell>
                  <TableCell className="text-sm whitespace-nowrap">{fmtDay(s.createdAt)}</TableCell>
                  <TableCell className="text-sm whitespace-nowrap">
                    {fmtDate(s.lastLoginAt)}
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
              <span className="figures text-ink-muted">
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
