'use client';

import { Badge, Tabs, TabsContent, TabsList, TabsTrigger } from '@codeforge/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { PageTitle } from '@/components/admin-shell';
import { useCan } from '@/components/admin-context';
import { LoadError, Loading } from '@/components/common';
import { fmtDate } from '@/lib/can';
import { useApi } from '@/lib/query';
import { StudentActions } from './actions';
import { ActivityTab, OverviewTab, ProgressTab, QuizTab, type Profile } from './sections';

/** The full student profile (SPEC §3 "student 360°"). */
export default function StudentPage() {
  const { id } = useParams<{ id: string }>();
  const [tab, setTab] = useState('overview');
  const canWrite = useCan('students.write');
  const { data, error, isLoading } = useApi<Profile>(`/admin/students/${id}`);

  if (isLoading) return <Loading />;
  if (error || !data) return <LoadError error={error} />;
  const { student: s, summary } = data;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/students" className="text-primary hover:underline">
          Students
        </Link>
      </p>
      <PageTitle
        eyebrow="Student"
        title={
          <span className="flex flex-wrap items-center gap-3">
            {s.fullName}
            {s.status === 'BLOCKED' ? <Badge tone="error">Blocked</Badge> : null}
            {s.isTest ? <Badge tone="neutral">Test account</Badge> : null}
            {s.leaderboardExcluded ? <Badge tone="neutral">Off the leaderboard</Badge> : null}
          </span>
        }
        actions={canWrite ? <StudentActions profile={data} /> : null}
      >
        <span className="flex flex-wrap gap-x-4 gap-y-1">
          <span>{s.email}</span>
          <span className="figures">{s.mobile}</span>
          <span>Registered {fmtDate(s.createdAt)}</span>
          <span>Last sign-in {fmtDate(s.lastLoginAt)}</span>
        </span>
        {s.status === 'BLOCKED' && s.blockedReason ? (
          <span className="mt-1 block text-error">
            Blocked {fmtDate(s.blockedAt)}: {s.blockedReason}
          </span>
        ) : null}
      </PageTitle>

      <dl className="mb-8 grid grid-cols-2 gap-px border border-rule bg-rule sm:grid-cols-3 xl:grid-cols-6">
        {[
          ['Watch time', `${summary.watchMinutes} min`],
          ['Sub-chapters done', String(summary.completedSubChapters)],
          ['Test attempts', String(summary.quizAttempts)],
          ['Pass rate', summary.passRate === null ? '—' : `${summary.passRate}%`],
          [
            'Leaderboard points',
            `${summary.firstAttemptPoints}${summary.firstAttemptAccuracy === null ? '' : ` · ${summary.firstAttemptAccuracy}%`}`,
          ],
          ['Live classes', `${summary.liveClasses} · ${summary.liveMinutes} min`],
        ].map(([k, v]) => (
          <div key={k} className="flex flex-col gap-1 bg-surface px-4 py-3">
            <dt className="text-xs text-ink-subtle">{k}</dt>
            <dd className="figures text-base">{v}</dd>
          </div>
        ))}
      </dl>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList aria-label="Student profile">
          <TabsTrigger value="overview">Access and payments</TabsTrigger>
          <TabsTrigger value="progress">Progress</TabsTrigger>
          <TabsTrigger value="quiz">Test answers</TabsTrigger>
          <TabsTrigger value="activity">Sign-ins and activity</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <OverviewTab profile={data} canWrite={canWrite} />
        </TabsContent>
        <TabsContent value="progress">
          {tab === 'progress' ? <ProgressTab id={id} canWrite={canWrite} /> : null}
        </TabsContent>
        <TabsContent value="quiz">{tab === 'quiz' ? <QuizTab id={id} /> : null}</TabsContent>
        <TabsContent value="activity">
          {tab === 'activity' ? <ActivityTab id={id} /> : null}
        </TabsContent>
      </Tabs>
    </>
  );
}
