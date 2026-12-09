'use client';

import {
  Alert,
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
} from '@codeforge/ui';
import Link from 'next/link';
import { useState } from 'react';
import { useCan } from '@/components/admin-context';
import { PageTitle } from '@/components/admin-shell';
import { LoadError, Loading, StatusBadge } from '@/components/common';
import { fmtDate } from '@/lib/can';
import { useApi } from '@/lib/query';
import { ScheduleDialog } from './schedule-dialog';

interface Row {
  id: string;
  title: string;
  status: string;
  scheduledStartAt: string;
  scheduledDurationMin: number;
  uniqueViewers: number | null;
  course: { title: string };
  host: { fullName: string };
  _count: { messages: number };
}

export default function LiveClassesPage() {
  const [scope, setScope] = useState<'upcoming' | 'past'>('upcoming');
  const canHost = useCan('live.host');
  const { data, error, isLoading } = useApi<{ classes: Row[]; liveConfigured: boolean }>(
    `/admin/live-classes?scope=${scope}`,
  );

  return (
    <>
      <PageTitle
        eyebrow="Live"
        title="Live classes"
        actions={canHost ? <ScheduleDialog trigger={<Button>Schedule a class</Button>} /> : null}
      >
        Subscribers of the course can watch and ask questions in the chat. Times are shown in Indian
        time.
      </PageTitle>
      {data && !data.liveConfigured ? (
        <Alert tone="warning" title="LiveKit is not configured" className="mb-6">
          Set the LIVEKIT_ settings in services/api/.env (locally, start the livekit container) to
          run classes.
        </Alert>
      ) : null}
      <Tabs
        value={scope}
        onValueChange={(v) => setScope(v as 'upcoming' | 'past')}
        className="mb-4"
      >
        <TabsList>
          <TabsTrigger value="upcoming">Upcoming</TabsTrigger>
          <TabsTrigger value="past">Past</TabsTrigger>
        </TabsList>
      </Tabs>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : !data?.classes.length ? (
        <EmptyState title={scope === 'upcoming' ? 'No classes scheduled' : 'No past classes'} />
      ) : (
        <Table label="Live classes" density="compact">
          <TableHeader>
            <TableRow>
              <TableHead>Class</TableHead>
              <TableHead>Starts</TableHead>
              <TableHead>Host</TableHead>
              <TableHead>Status</TableHead>
              {scope === 'past' ? <TableHead numeric>Viewers</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.classes.map((c) => (
              <TableRow key={c.id}>
                <TableCell>
                  <Link href={`/live/${c.id}`} className="font-medium text-primary hover:underline">
                    {c.title}
                  </Link>
                  <span className="block text-xs text-ink-subtle">{c.course.title}</span>
                </TableCell>
                <TableCell className="text-sm whitespace-nowrap">
                  {fmtDate(c.scheduledStartAt)}
                  <span className="block text-xs text-ink-subtle">
                    {c.scheduledDurationMin} min
                  </span>
                </TableCell>
                <TableCell className="text-sm">{c.host.fullName}</TableCell>
                <TableCell>
                  <StatusBadge status={c.status} />
                </TableCell>
                {scope === 'past' ? <TableCell numeric>{c.uniqueViewers ?? '—'}</TableCell> : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
