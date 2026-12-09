'use client';

import {
  Button,
  EmptyState,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Fragment, useState } from 'react';
import { PageTitle } from '@/components/admin-shell';
import { LoadError, Loading } from '@/components/common';
import { fmtDate } from '@/lib/can';

interface Entry {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  ipAddress: string | null;
  createdAt: string;
  adminUser: { fullName: string; email: string } | null;
}
interface AuditPage {
  entries: Entry[];
  nextBefore: string | null;
  filters: { actions: string[]; entityTypes: string[] };
}

const ALL = '__all';

export default function AuditPage() {
  const [action, setAction] = useState(ALL);
  const [entityType, setEntityType] = useState(ALL);
  const [expanded, setExpanded] = useState<string | null>(null);

  const query = useInfiniteQuery({
    queryKey: ['/admin/audit', action, entityType],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams({ limit: '50' });
      if (action !== ALL) qs.set('action', action);
      if (entityType !== ALL) qs.set('entityType', entityType);
      if (pageParam) qs.set('before', pageParam);
      return api<AuditPage>(`/admin/audit?${qs.toString()}`);
    },
    getNextPageParam: (last) => last.nextBefore,
  });

  const filters = query.data?.pages[0]?.filters;
  const entries = query.data?.pages.flatMap((p) => p.entries) ?? [];

  return (
    <>
      <PageTitle
        eyebrow="Administration"
        title="Audit log"
        actions={
          <Button asChild variant="secondary">
            <a
              href={`/api/admin/audit/export?${new URLSearchParams({ ...(action !== ALL ? { action } : {}), ...(entityType !== ALL ? { entityType } : {}) }).toString()}`}
            >
              Export CSV
            </a>
          </Button>
        }
      >
        Every change made in the admin panel, newest first. Passwords and secrets are never
        recorded.
      </PageTitle>
      <div className="mb-4 flex flex-wrap gap-3">
        <Select
          aria-label="Action"
          className="h-9 w-64"
          value={action}
          onValueChange={setAction}
          options={[
            { value: ALL, label: 'All actions' },
            ...(filters?.actions ?? []).map((a) => ({ value: a, label: a })),
          ]}
        />
        <Select
          aria-label="Record type"
          className="h-9 w-56"
          value={entityType}
          onValueChange={setEntityType}
          options={[
            { value: ALL, label: 'All record types' },
            ...(filters?.entityTypes ?? []).map((e) => ({ value: e, label: e })),
          ]}
        />
      </div>
      {query.isLoading ? (
        <Loading />
      ) : query.error ? (
        <LoadError error={query.error} />
      ) : !entries.length ? (
        <EmptyState title="Nothing recorded yet" />
      ) : (
        <>
          <Table label="Audit log" density="compact">
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Staff</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Record</TableHead>
                <TableHead>IP address</TableHead>
                <TableHead>
                  <span className="sr-only">Details</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((e) => (
                <Fragment key={e.id}>
                  <TableRow>
                    <TableCell className="whitespace-nowrap text-sm">
                      {fmtDate(e.createdAt)}
                    </TableCell>
                    <TableCell className="text-sm">{e.adminUser?.fullName ?? '—'}</TableCell>
                    <TableCell className="figures text-sm">{e.action}</TableCell>
                    <TableCell className="text-sm">
                      {e.entityType}
                      {e.entityId ? (
                        <span className="figures block max-w-48 truncate text-xs text-ink-subtle">
                          {e.entityId}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="figures text-sm">{e.ipAddress ?? '—'}</TableCell>
                    <TableCell className="text-right">
                      {e.before !== null || e.after !== null ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-expanded={expanded === e.id}
                          onClick={() => setExpanded((v) => (v === e.id ? null : e.id))}
                        >
                          {expanded === e.id ? 'Hide' : 'Details'}
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                  {expanded === e.id ? (
                    <TableRow>
                      <TableCell colSpan={6}>
                        <div className="grid gap-4 md:grid-cols-2">
                          {(['before', 'after'] as const).map((k) => (
                            <div key={k} className="flex min-w-0 flex-col gap-1">
                              <span className="eyebrow">{k === 'before' ? 'Before' : 'After'}</span>
                              <pre className="max-h-72 overflow-auto rounded-xs bg-sunken p-3 text-xs">
                                {e[k] === null ? '—' : JSON.stringify(e[k], null, 2)}
                              </pre>
                            </div>
                          ))}
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : null}
                </Fragment>
              ))}
            </TableBody>
          </Table>
          {query.hasNextPage ? (
            <Button
              variant="secondary"
              className="mt-4"
              loading={query.isFetchingNextPage}
              onClick={() => void query.fetchNextPage()}
            >
              Show older entries
            </Button>
          ) : null}
        </>
      )}
    </>
  );
}
