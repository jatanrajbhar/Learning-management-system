'use client';

import {
  Badge,
  EmptyState,
  Stat,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@codeforge/ui';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { use } from 'react';
import { PageTitle, Panel } from '@/components/admin-shell';
import { LoadError, Loading, StatusBadge } from '@/components/common';
import { fmtDate } from '@/lib/can';
import { useApi } from '@/lib/query';

interface Faculty {
  id: string;
  name: string;
  designation: string;
  courses: { id: string; title: string }[];
}

interface LiveClassRow {
  id: string;
  title: string;
  course: string;
  status: string;
  scheduledStartAt: string;
  minutes: number;
}

interface LectureRow {
  id: string;
  title: string;
  kind: string;
  course: string;
  chapter: string;
  createdAt: string;
  minutes: number;
}

const hours = (minutes: number) => (minutes / 60).toFixed(1);

/** Everything one faculty member has taught: every live class hosted and every lecture published
 *  in the courses they teach (SPEC §3 "all the information about faculty"). */
export default function FacultyWorkloadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const {
    data: faculty,
    error: facultyError,
    isLoading: facultyLoading,
  } = useApi<{
    faculty: Faculty[];
  }>('/admin/faculty');
  const { data, error, isLoading } = useApi<{
    liveClasses: LiveClassRow[];
    lectures: LectureRow[];
  }>(`/admin/faculty/${id}/workload`);
  const me = faculty?.faculty.find((f) => f.id === id);

  if (facultyLoading || isLoading) return <Loading />;
  if (facultyError) return <LoadError error={facultyError} />;
  if (error) return <LoadError error={error} />;
  if (!me || !data) return <EmptyState title="Faculty profile not found" />;

  const liveMinutes = data.liveClasses.reduce((sum, c) => sum + c.minutes, 0);
  const recordedMinutes = data.lectures.reduce((sum, l) => sum + l.minutes, 0);

  return (
    <>
      <PageTitle
        eyebrow={
          <Link href="/faculty" className="inline-flex items-center gap-1.5 hover:text-ink">
            <ArrowLeft size={14} strokeWidth={1.5} aria-hidden /> Faculty
          </Link>
        }
        title={me.name}
      >
        {me.designation}
        {me.courses.length ? ` · Teaches: ${me.courses.map((c) => c.title).join(', ')}` : ''}
      </PageTitle>

      <div className="mb-8 grid grid-cols-2 gap-6 border-y border-rule py-5 sm:grid-cols-4">
        <Stat label="Live classes hosted" value={String(data.liveClasses.length)} />
        <Stat label="Hours live" value={hours(liveMinutes)} />
        <Stat label="Lectures published" value={String(data.lectures.length)} />
        <Stat label="Hours recorded" value={hours(recordedMinutes)} />
      </div>

      <div className="flex flex-col gap-8">
        <Panel title="Live classes hosted">
          {data.liveClasses.length === 0 ? (
            <EmptyState title="No live classes hosted yet" />
          ) : (
            <Table label="Live classes hosted" density="compact">
              <TableHeader>
                <TableRow>
                  <TableHead>Class</TableHead>
                  <TableHead>Course</TableHead>
                  <TableHead>Scheduled for</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead numeric>Duration</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.liveClasses.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>{c.title}</TableCell>
                    <TableCell>{c.course}</TableCell>
                    <TableCell>{fmtDate(c.scheduledStartAt)}</TableCell>
                    <TableCell>
                      <StatusBadge status={c.status} />
                    </TableCell>
                    <TableCell numeric>{c.minutes} min</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Panel>

        <Panel title="Lectures published">
          {data.lectures.length === 0 ? (
            <EmptyState title="No published lectures yet" />
          ) : (
            <Table label="Lectures published" density="compact">
              <TableHeader>
                <TableRow>
                  <TableHead>Lecture</TableHead>
                  <TableHead>Course</TableHead>
                  <TableHead>Chapter</TableHead>
                  <TableHead>Published</TableHead>
                  <TableHead numeric>Duration</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.lectures.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>
                      {l.title}
                      {l.kind === 'LIVE_RECORDING' ? (
                        <Badge tone="neutral" className="ml-2">
                          From a live class
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell>{l.course}</TableCell>
                    <TableCell>{l.chapter}</TableCell>
                    <TableCell>{fmtDate(l.createdAt)}</TableCell>
                    <TableCell numeric>{l.minutes} min</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Panel>
      </div>
    </>
  );
}
