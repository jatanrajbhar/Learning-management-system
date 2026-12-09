'use client';

import {
  Button,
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
import { DayChart } from '@/components/day-chart';
import { LoadError, Loading, StatusBadge } from '@/components/common';
import { fmtDate, rupees } from '@/lib/can';
import { useApi } from '@/lib/query';

interface Money {
  orders: number;
  receivedPaise: number;
  refundedPaise: number;
  netPaise: number;
}
interface Dashboard {
  generatedAt: string;
  revenue: { today: Money; month: Money };
  activeSubscribers: number;
  registrations: { today: number; last7Days: number; month: number };
  completion: {
    courseId: string;
    title: string;
    students: number;
    completed: number;
    ratePercent: number | null;
  }[];
  liveNow: { id: string; title: string; actualStartAt: string | null; viewersNow: number }[];
  upcomingLive: {
    id: string;
    title: string;
    scheduledStartAt: string;
    scheduledDurationMin: number;
    course: { title: string } | null;
  }[];
  enquiries: {
    open: number;
    recent: {
      id: string;
      name: string;
      subject: string | null;
      status: string;
      createdAt: string;
    }[];
  };
  pendingDataRequests: number;
  series: Record<
    'revenue' | 'refunds' | 'registrations' | 'learners',
    { day: string; value: number }[]
  > & { days: number };
}

const count = new Intl.NumberFormat('en-IN');
const compactInr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  notation: 'compact',
  maximumFractionDigits: 1,
});
const sum = (s: { value: number }[]) => s.reduce((t, p) => t + p.value, 0);

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex flex-col gap-1 bg-surface px-4 py-3">
      <dt className="text-xs text-ink-subtle">{label}</dt>
      <dd className="figures text-xl text-ink">{value}</dd>
      {note ? <dd className="text-xs text-ink-subtle">{note}</dd> : null}
    </div>
  );
}

/** The ADMIN dashboard (SPEC §3): money, students, completion, live classes and enquiries. */
export function Dashboard() {
  const [days, setDays] = useState('30');
  const { data, error, isLoading } = useApi<Dashboard>(`/admin/analytics/dashboard?days=${days}`, {
    refetchInterval: 60_000,
  });

  if (isLoading) return <Loading />;
  if (error || !data) return <LoadError error={error} />;
  const { revenue, registrations: reg, series } = data;

  return (
    <div className="flex flex-col gap-6">
      <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-md border border-rule bg-rule sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Received today"
          value={rupees(revenue.today.netPaise)}
          note={`${revenue.today.orders} paid ${revenue.today.orders === 1 ? 'order' : 'orders'}${revenue.today.refundedPaise ? ` · ${rupees(revenue.today.refundedPaise)} refunded` : ''}`}
        />
        <Stat
          label="Received this month"
          value={rupees(revenue.month.netPaise)}
          note={`${revenue.month.orders} paid · ${rupees(revenue.month.refundedPaise)} refunded`}
        />
        <Stat
          label="Active subscribers"
          value={count.format(data.activeSubscribers)}
          note="Students with access today"
        />
        <Stat
          label="New registrations"
          value={count.format(reg.today)}
          note={`today · ${reg.last7Days} in 7 days · ${reg.month} this month`}
        />
      </dl>
      <p className="-mt-3 text-xs text-ink-subtle">
        Amounts include GST, net of refunds processed in the period. Test accounts are left out.
        Indian time; updated {fmtDate(data.generatedAt)}.
      </p>

      <section className="flex flex-col gap-4 rounded-md border border-rule bg-surface p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-sans text-base font-semibold">Over time</h2>
          <div className="flex items-end gap-2">
            <div className="w-36">
              <Select
                aria-label="Period"
                value={days}
                onValueChange={setDays}
                options={[
                  { value: '7', label: 'Last 7 days' },
                  { value: '30', label: 'Last 30 days' },
                  { value: '90', label: 'Last 90 days' },
                ]}
              />
            </div>
            <Button asChild variant="secondary">
              <a href={`/api/admin/analytics/dashboard.csv?days=${days}`}>Export CSV</a>
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-x-10 gap-y-8 border-t border-rule pt-5 lg:grid-cols-2">
          <DayChart
            title="Received per day"
            points={series.revenue}
            format={(v) => rupees(v)}
            axisFormat={(v) => compactInr.format(v / 100)}
            summary={`${rupees(sum(series.revenue))} in ${series.days} days`}
          />
          <DayChart
            title="New registrations per day"
            points={series.registrations}
            format={(v) => count.format(v)}
            integer
            summary={`${count.format(sum(series.registrations))} in ${series.days} days`}
          />
          <DayChart
            title="Students who watched a lecture"
            points={series.learners}
            format={(v) => `${count.format(v)} ${v === 1 ? 'student' : 'students'}`}
            axisFormat={(v) => count.format(v)}
            integer
          />
          <DayChart
            title="Refunds per day"
            points={series.refunds}
            format={(v) => rupees(v)}
            axisFormat={(v) => compactInr.format(v / 100)}
            summary={`${rupees(sum(series.refunds))} in ${series.days} days`}
          />
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-md border border-rule bg-surface p-4 md:p-5">
        <h2 className="font-sans text-base font-semibold">Course completion</h2>
        <Table label="Course completion" density="compact">
          <TableHeader>
            <TableRow>
              <TableHead>Course</TableHead>
              <TableHead numeric>Students (ever subscribed)</TableHead>
              <TableHead numeric>Completed every sub-chapter</TableHead>
              <TableHead numeric>Completion rate</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.completion.map((c) => (
              <TableRow key={c.courseId}>
                <TableCell>{c.title}</TableCell>
                <TableCell numeric>{count.format(c.students)}</TableCell>
                <TableCell numeric>{count.format(c.completed)}</TableCell>
                <TableCell numeric>{c.ratePercent === null ? '—' : `${c.ratePercent}%`}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="flex flex-col gap-3 rounded-md border border-rule bg-surface p-4 md:p-5">
          <h2 className="font-sans text-base font-semibold">Live classes</h2>
          {data.liveNow.map((l) => (
            <p
              key={l.id}
              className="flex flex-wrap items-baseline justify-between gap-2 border-l-2 border-error pl-3 text-sm"
            >
              <Link href={`/live/${l.id}`} className="font-medium hover:underline">
                Live now: {l.title}
              </Link>
              <span className="figures text-ink-muted">
                {l.viewersNow} {l.viewersNow === 1 ? 'viewer' : 'viewers'}
              </span>
            </p>
          ))}
          {data.upcomingLive.length ? (
            <ul className="flex flex-col border-t border-rule">
              {data.upcomingLive.map((l) => (
                <li
                  key={l.id}
                  className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule py-2 text-sm last:border-b-0"
                >
                  <Link href={`/live/${l.id}`} className="hover:underline">
                    {l.title}
                  </Link>
                  <span className="text-ink-muted">
                    {fmtDate(l.scheduledStartAt)} · {l.scheduledDurationMin} min
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-subtle">No live classes scheduled.</p>
          )}
        </section>

        <section className="flex flex-col gap-3 rounded-md border border-rule bg-surface p-4 md:p-5">
          <h2 className="flex items-baseline justify-between gap-2 font-sans text-base font-semibold">
            Recent enquiries
            <Link href="/enquiries" className="text-sm font-normal text-primary hover:underline">
              {data.enquiries.open} new
            </Link>
          </h2>
          {data.enquiries.recent.length ? (
            <ul className="flex flex-col border-t border-rule">
              {data.enquiries.recent.map((e) => (
                <li
                  key={e.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-rule py-2 text-sm last:border-b-0"
                >
                  <Link href={`/enquiries/${e.id}`} className="min-w-0 truncate hover:underline">
                    {e.name}
                    {e.subject ? <span className="text-ink-muted"> — {e.subject}</span> : null}
                  </Link>
                  <span className="flex items-center gap-2 text-xs text-ink-subtle">
                    {fmtDate(e.createdAt)}
                    <StatusBadge status={e.status} />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-subtle">No enquiries yet.</p>
          )}
          {data.pendingDataRequests ? (
            <p className="text-sm text-ink-muted">
              <Link href="/data-requests" className="text-primary hover:underline">
                {data.pendingDataRequests} data{' '}
                {data.pendingDataRequests === 1 ? 'request' : 'requests'}
              </Link>{' '}
              from students waiting (download or delete my data).
            </p>
          ) : null}
        </section>
      </div>
    </div>
  );
}
