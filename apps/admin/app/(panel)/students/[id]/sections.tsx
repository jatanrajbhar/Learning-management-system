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
  type BadgeTone,
} from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ConfirmButton, LoadError, Loading, StatusBadge } from '@/components/common';
import { fmtDate, fmtDay, rupees } from '@/lib/can';
import { useAction, useApi } from '@/lib/query';
import { ExtendDialog, RevokeAccessDialog } from './actions';

export interface Profile {
  student: {
    id: string;
    fullName: string;
    email: string;
    emailVerified: boolean;
    mobile: string;
    stateCode: string;
    profession: string;
    referralCode: string;
    nickname: string | null;
    status: string;
    blockedAt: string | null;
    blockedReason: string | null;
    isTest: boolean;
    leaderboardExcluded: boolean;
    nameLockedAt: string | null;
    createdAt: string;
    lastLoginAt: string | null;
  };
  summary: {
    watchMinutes: number;
    completedSubChapters: number;
    quizAttempts: number;
    passRate: number | null;
    firstAttemptPoints: number;
    firstAttemptAccuracy: number | null;
    liveClasses: number;
    liveMinutes: number;
  };
  entitlements: {
    id: string;
    course: { id: string; title: string };
    source: string;
    validFrom: string;
    validUntil: string;
    revokedAt: string | null;
    revokedReason: string | null;
    note: string | null;
    order: { id: string; reference: string } | null;
    grantedBy: string | null;
    active: boolean;
  }[];
  orders: {
    id: string;
    reference: string;
    status: string;
    course: string;
    couponCode: string | null;
    totalPaise: number;
    refundedPaise: number;
    createdAt: string;
    paidAt: string | null;
    invoice: { id: string; invoiceNumber: string } | null;
  }[];
  certificates: {
    id: string;
    number: string;
    course: string;
    name: string;
    issuedAt: string;
    revokedAt: string | null;
    revokedReason: string | null;
  }[];
  referrals: {
    referredBy: {
      id: string;
      fullName: string;
      email: string;
      status: string;
      flagged: boolean;
    } | null;
    referred: {
      id: string;
      referee: { id: string; fullName: string; email: string };
      status: string;
      flagged: boolean;
      createdAt: string;
      subscribedAt: string | null;
    }[];
  };
  dataRequests: {
    id: string;
    type: string;
    status: string;
    requestedAt: string;
    resolvedAt: string | null;
  }[];
  courses: { id: string; title: string; validityDays: number }[];
}

const SOURCE: Record<string, string> = {
  PAYMENT: 'Payment',
  ADMIN_GRANT: 'Granted by staff',
  COUPON_FULL: '100% coupon',
};
const PROFESSION: Record<string, string> = {
  SOFTWARE_DEVELOPER: 'Working developer',
  CAREER_SWITCHER: 'Career switcher',
  CS_STUDENT: 'Computer science student',
  BOOTCAMP_GRADUATE: 'Bootcamp graduate',
  DESIGNER: 'Designer moving into code',
  FREELANCER: 'Freelancer',
  IT_PROFESSIONAL: 'IT, QA or support professional',
  STUDENT: 'Student',
  OTHER: 'Other',
};

function Section({
  title,
  children,
  aside,
}: {
  title: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-sans text-base font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

const None = ({ children }: { children: ReactNode }) => (
  <p className="text-sm text-ink-subtle">{children}</p>
);

// ---------------------------------------------------------------------------

export function OverviewTab({ profile, canWrite }: { profile: Profile; canWrite: boolean }) {
  const { student: s, entitlements, orders, certificates, referrals, dataRequests } = profile;
  return (
    <div className="flex flex-col gap-10">
      <Section title="Access">
        {entitlements.length ? (
          <Table label="Access" density="compact">
            <TableHeader>
              <TableRow>
                <TableHead>Course</TableHead>
                <TableHead>From</TableHead>
                <TableHead>Until</TableHead>
                <TableHead>How</TableHead>
                <TableHead>State</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entitlements.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="text-sm">{e.course.title}</TableCell>
                  <TableCell className="text-sm whitespace-nowrap">{fmtDay(e.validFrom)}</TableCell>
                  <TableCell className="text-sm whitespace-nowrap">
                    {fmtDay(e.validUntil)}
                  </TableCell>
                  <TableCell className="text-sm">
                    {SOURCE[e.source] ?? e.source}
                    {e.order ? (
                      <Link
                        href={`/payments/${e.order.id}`}
                        className="figures block text-xs text-primary hover:underline"
                      >
                        {e.order.reference}
                      </Link>
                    ) : null}
                    {e.grantedBy ? (
                      <span className="block text-xs text-ink-subtle">by {e.grantedBy}</span>
                    ) : null}
                    {e.note ? (
                      <span className="block text-xs text-ink-subtle">{e.note}</span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-sm">
                    {e.revokedAt ? (
                      <>
                        <Badge tone="error">Revoked</Badge>
                        <span className="mt-1 block max-w-56 text-xs text-ink-subtle">
                          {fmtDay(e.revokedAt)}: {e.revokedReason}
                        </span>
                      </>
                    ) : e.active ? (
                      <Badge tone="success">Active</Badge>
                    ) : new Date(e.validFrom) > new Date() ? (
                      <Badge tone="primary">Starts later</Badge>
                    ) : (
                      <Badge tone="warning">Ended</Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    {canWrite && !e.revokedAt ? (
                      <span className="flex flex-wrap justify-end gap-2">
                        <ExtendDialog studentId={s.id} entitlement={e} />
                        <RevokeAccessDialog studentId={s.id} entitlement={e} />
                      </span>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <None>No access yet. Use “Grant access” to give access without payment.</None>
        )}
      </Section>

      <Section title="Payments and invoices">
        {orders.length ? (
          <Table label="Payments" density="compact">
            <TableHeader>
              <TableRow>
                <TableHead>Order</TableHead>
                <TableHead>Course</TableHead>
                <TableHead numeric>Amount</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Date</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.map((o) => (
                <TableRow key={o.id}>
                  <TableCell>
                    <Link
                      href={`/payments/${o.id}`}
                      className="figures text-primary hover:underline"
                    >
                      {o.reference}
                    </Link>
                    {o.invoice ? (
                      <a
                        href={`/api/admin/invoices/${o.invoice.id}/pdf`}
                        target="_blank"
                        rel="noopener"
                        className="figures block text-xs text-ink-subtle hover:underline"
                      >
                        {o.invoice.invoiceNumber}
                      </a>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-sm">
                    {o.course}
                    {o.couponCode ? (
                      <span className="figures block text-xs text-ink-subtle">{o.couponCode}</span>
                    ) : null}
                  </TableCell>
                  <TableCell numeric>
                    {rupees(o.totalPaise)}
                    {o.refundedPaise ? (
                      <span className="block text-xs text-ink-subtle">
                        – {rupees(o.refundedPaise)} refunded
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={o.status} />
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap">
                    {fmtDate(o.paidAt ?? o.createdAt)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <None>No payments.</None>
        )}
      </Section>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-2">
        <Section title="Details">
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            {(
              [
                ['Email', `${s.email}${s.emailVerified ? '' : ' (not confirmed)'}`],
                ['Mobile', s.mobile],
                ['State code', s.stateCode],
                ['Profession', PROFESSION[s.profession] ?? s.profession],
                [
                  'Name confirmed for certificates',
                  s.nameLockedAt ? fmtDate(s.nameLockedAt) : 'Not yet',
                ],
                ['Leaderboard name', s.nickname ?? 'First name and initial'],
                ['Referral code', s.referralCode],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-ink-subtle">{k}</dt>
                <dd className="min-w-0 break-words">{v}</dd>
              </div>
            ))}
          </dl>
        </Section>

        <Section
          title="Certificates"
          aside={
            certificates.length ? (
              <Link
                href={`/certificates?q=${encodeURIComponent(s.email)}`}
                className="text-sm text-primary hover:underline"
              >
                Revoke or reissue
              </Link>
            ) : null
          }
        >
          {certificates.length ? (
            <ul className="flex flex-col border-t border-rule">
              {certificates.map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule py-2 text-sm"
                >
                  <span>
                    <a
                      href={`/api/admin/certificates/${c.id}/pdf`}
                      target="_blank"
                      rel="noopener"
                      className="figures text-primary hover:underline"
                    >
                      {c.number}
                    </a>{' '}
                    {c.course}
                    <span className="block text-xs text-ink-subtle">Name printed: {c.name}</span>
                  </span>
                  {c.revokedAt ? (
                    <Badge tone="error">Revoked</Badge>
                  ) : (
                    <span className="text-ink-muted">{fmtDay(c.issuedAt)}</span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <None>No certificates.</None>
          )}
        </Section>

        <Section title="Referrals">
          <div className="flex flex-col gap-3 text-sm">
            <p>
              {referrals.referredBy ? (
                <>
                  Referred by{' '}
                  <Link
                    href={`/students/${referrals.referredBy.id}`}
                    className="text-primary hover:underline"
                  >
                    {referrals.referredBy.fullName}
                  </Link>{' '}
                  <StatusBadge status={referrals.referredBy.status} />
                  {referrals.referredBy.flagged ? (
                    <Badge tone="warning" className="ml-2">
                      Flagged
                    </Badge>
                  ) : null}
                </>
              ) : (
                <span className="text-ink-subtle">Not referred by anyone.</span>
              )}
            </p>
            {referrals.referred.length ? (
              <ul className="flex flex-col border-t border-rule">
                {referrals.referred.map((r) => (
                  <li
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-rule py-2"
                  >
                    <Link href={`/students/${r.referee.id}`} className="hover:underline">
                      {r.referee.fullName}{' '}
                      <span className="text-ink-subtle">{r.referee.email}</span>
                    </Link>
                    <span className="flex items-center gap-2">
                      {r.flagged ? <Badge tone="warning">Flagged</Badge> : null}
                      <StatusBadge status={r.status} />
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <span className="text-ink-subtle">Has not referred anyone.</span>
            )}
          </div>
        </Section>

        <Section title="Data requests">
          {dataRequests.length ? (
            <ul className="flex flex-col border-t border-rule">
              {dataRequests.map((d) => (
                <li
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-rule py-2 text-sm"
                >
                  <span>
                    {d.type === 'EXPORT'
                      ? 'Download my data'
                      : d.type === 'DELETE'
                        ? 'Delete my account'
                        : d.type}{' '}
                    <span className="text-ink-subtle">{fmtDate(d.requestedAt)}</span>
                  </span>
                  <StatusBadge status={d.status} />
                </li>
              ))}
            </ul>
          ) : (
            <None>None.</None>
          )}
        </Section>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

interface ProgressRow {
  id: string;
  label: string;
  chapterTitle: string;
  title: string;
  isRequired: boolean;
  hasQuiz: boolean;
  state: 'locked' | 'open' | 'completed';
  durationSec: number | null;
  watchedPercent: number | null;
  watchMinutes: number;
  playbackSessions: number;
  videoCompletedAt: string | null;
  quizPassedAt: string | null;
  completedAt: string | null;
  failures: number;
  rewatchRequired: boolean;
  attempts: number;
  firstAttemptScore: number | null;
}
const STATE: Record<ProgressRow['state'], { label: string; tone: BadgeTone }> = {
  completed: { label: 'Complete', tone: 'success' },
  open: { label: 'Open', tone: 'primary' },
  locked: { label: 'Locked', tone: 'neutral' },
};

export function ProgressTab({ id, canWrite }: { id: string; canWrite: boolean }) {
  const { data, error, isLoading } = useApi<{
    courses: { id: string; title: string; subChapters: ProgressRow[] }[];
  }>(`/admin/students/${id}/progress`);
  const reset = useAction(
    (subId: string) => api(`/admin/students/${id}/progress/${subId}/reset`, { method: 'POST' }),
    {
      invalidate: [`/admin/students/${id}`],
      success: 'Progress reset. The student takes this sub-chapter again.',
    },
  );
  if (isLoading) return <Loading />;
  if (error || !data) return <LoadError error={error} />;
  if (!data.courses.length)
    return (
      <EmptyState
        title="No courses yet"
        description="Progress appears once the student has access to a course."
      />
    );

  return (
    <div className="flex flex-col gap-10">
      {data.courses.map((c) => (
        <Section key={c.id} title={c.title}>
          <Table label={`Progress in ${c.title}`} density="compact">
            <TableHeader>
              <TableRow>
                <TableHead>Sub-chapter</TableHead>
                <TableHead>State</TableHead>
                <TableHead numeric>Watched</TableHead>
                <TableHead numeric>Watch time</TableHead>
                <TableHead>Test</TableHead>
                <TableHead>Completed</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {c.subChapters.map((r) => {
                const started =
                  r.watchedPercent ||
                  r.videoCompletedAt ||
                  r.completedAt ||
                  r.failures ||
                  r.rewatchRequired;
                return (
                  <TableRow key={r.id}>
                    <TableCell className="text-sm">
                      <span className="figures mr-2 text-ink-subtle">{r.label}</span>
                      {r.title}
                      {!r.isRequired ? (
                        <span className="ml-2 text-xs text-ink-subtle">optional</span>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <Badge tone={STATE[r.state].tone}>{STATE[r.state].label}</Badge>
                    </TableCell>
                    <TableCell numeric>
                      {r.watchedPercent === null ? '—' : `${r.watchedPercent}%`}
                    </TableCell>
                    <TableCell numeric>
                      {r.watchMinutes} min
                      {r.playbackSessions ? (
                        <span className="block text-xs text-ink-subtle">
                          {r.playbackSessions} {r.playbackSessions === 1 ? 'session' : 'sessions'}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-sm">
                      {!r.hasQuiz ? (
                        <span className="text-ink-subtle">No test</span>
                      ) : r.quizPassedAt ? (
                        <span className="text-success">Passed</span>
                      ) : r.attempts ? (
                        <span>Not passed</span>
                      ) : (
                        <span className="text-ink-subtle">Not taken</span>
                      )}
                      {r.attempts ? (
                        <span className="block text-xs text-ink-subtle">
                          {r.attempts} {r.attempts === 1 ? 'attempt' : 'attempts'}
                          {r.firstAttemptScore !== null ? ` · first ${r.firstAttemptScore}/3` : ''}
                        </span>
                      ) : null}
                      {r.rewatchRequired ? (
                        <span className="block text-xs text-warning">Must rewatch</span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-sm whitespace-nowrap">
                      {fmtDay(r.completedAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      {canWrite && started ? (
                        <ConfirmButton
                          label="Reset"
                          variant="ghost"
                          title={`Reset ${r.label} ${r.title}?`}
                          description="The watched record and test result for this sub-chapter are cleared, so the student watches it and takes the test again. Later sub-chapters lock until it is complete. Past test attempts stay in the history and leaderboard points do not change."
                          confirmLabel="Reset progress"
                          onConfirm={() => reset.mutateAsync(r.id)}
                        />
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------

interface Attempt {
  id: string;
  course: string;
  label: string;
  title: string;
  attemptNumber: number;
  isFirstAttempt: boolean;
  correctCount: number;
  passed: boolean | null;
  startedAt: string;
  completedAt: string | null;
  answers: {
    position: number;
    prompt: string;
    selected: string | null;
    correct: string | null;
    isCorrect: boolean | null;
  }[];
}

export function QuizTab({ id }: { id: string }) {
  const { data, error, isLoading } = useApi<{ attempts: Attempt[] }>(
    `/admin/students/${id}/quiz-attempts`,
  );
  if (isLoading) return <Loading />;
  if (error || !data) return <LoadError error={error} />;
  if (!data.attempts.length)
    return (
      <EmptyState
        title="No test attempts"
        description="Every answer appears here once the student takes a test."
      />
    );

  return (
    <div className="flex flex-col gap-8">
      <div className="flex justify-end">
        <Button asChild variant="secondary" size="sm">
          <a href={`/api/admin/students/${id}/quiz-attempts.csv`}>Export CSV</a>
        </Button>
      </div>
      {data.attempts.map((a) => (
        <section key={a.id} className="flex flex-col gap-2">
          <h3 className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-sans text-sm font-semibold">
            <span>
              <span className="figures mr-2 text-ink-subtle">{a.label}</span>
              {a.title}
            </span>
            <span className="text-xs font-normal text-ink-subtle">
              Attempt {a.attemptNumber}
              {a.isFirstAttempt ? ' (counts for the leaderboard)' : ''} ·{' '}
              {a.completedAt ? fmtDate(a.completedAt) : 'not finished'}
            </span>
            {a.completedAt ? (
              <Badge tone={a.passed ? 'success' : 'error'} mono>
                {a.correctCount}/3 {a.passed ? 'passed' : 'failed'}
              </Badge>
            ) : null}
          </h3>
          <Table label={`Answers, ${a.label} attempt ${a.attemptNumber}`} density="compact">
            <TableHeader>
              <TableRow>
                <TableHead>Question</TableHead>
                <TableHead>Answer given</TableHead>
                <TableHead>Correct answer</TableHead>
                <TableHead>Result</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {a.answers.map((x) => (
                <TableRow key={x.position}>
                  <TableCell className="max-w-md text-sm">{x.prompt}</TableCell>
                  <TableCell className="max-w-xs text-sm">
                    {x.selected ?? <span className="text-ink-subtle">Not answered</span>}
                  </TableCell>
                  <TableCell className="max-w-xs text-sm text-ink-muted">{x.correct}</TableCell>
                  <TableCell className="text-sm">
                    {x.isCorrect === null ? (
                      '—'
                    ) : x.isCorrect ? (
                      <span className="text-success">Right</span>
                    ) : (
                      <span className="text-error">Wrong</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------

interface Activity {
  sessions: {
    id: string;
    device: string | null;
    userAgent: string | null;
    ipAddress: string | null;
    createdAt: string;
    lastSeenAt: string;
    revokedAt: string | null;
    revokedReason: string | null;
    active: boolean;
  }[];
  logins: {
    id: string;
    outcome: string;
    ipAddress: string | null;
    userAgent: string | null;
    createdAt: string;
  }[];
  playback: {
    id: string;
    label: string;
    title: string;
    startedAt: string;
    minutes: number;
    maxRate: number;
  }[];
  live: {
    id: string;
    liveClassId: string;
    title: string;
    joinedAt: string;
    leftAt: string | null;
  }[];
}
const REVOKE_REASON: Record<string, string> = {
  logout: 'Signed out',
  admin_sign_out: 'Signed out by staff',
  blocked: 'Account blocked',
  password_changed: 'Password changed',
  password_reset: 'Password reset',
  device_limit: 'Device limit reached',
  account_blocked: 'Account blocked',
  revoked_by_user: 'Signed out by the student',
  signed_out_everywhere: 'Signed out everywhere',
  expired: 'Expired',
};
const OUTCOME: Record<string, { label: string; tone: BadgeTone }> = {
  SUCCESS: { label: 'Signed in', tone: 'success' },
  BAD_CREDENTIALS: { label: 'Wrong password', tone: 'warning' },
  BLOCKED: { label: 'Refused: blocked', tone: 'error' },
  RATE_LIMITED: { label: 'Too many attempts', tone: 'error' },
};

export function ActivityTab({ id }: { id: string }) {
  const { data, error, isLoading } = useApi<Activity>(`/admin/students/${id}/activity`);
  if (isLoading) return <Loading />;
  if (error || !data) return <LoadError error={error} />;

  return (
    <div className="flex flex-col gap-10">
      <Section title="Sessions">
        {data.sessions.length ? (
          <Table label="Sessions" density="compact">
            <TableHeader>
              <TableRow>
                <TableHead>Device</TableHead>
                <TableHead>IP address</TableHead>
                <TableHead>Signed in</TableHead>
                <TableHead>Last seen</TableHead>
                <TableHead>State</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.sessions.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="max-w-xs text-sm">
                    {s.device ?? 'Unknown device'}
                    {s.userAgent ? (
                      <span className="block truncate text-xs text-ink-subtle">{s.userAgent}</span>
                    ) : null}
                  </TableCell>
                  <TableCell className="figures text-sm">{s.ipAddress ?? '—'}</TableCell>
                  <TableCell className="text-sm whitespace-nowrap">
                    {fmtDate(s.createdAt)}
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap">
                    {fmtDate(s.lastSeenAt)}
                  </TableCell>
                  <TableCell className="text-sm">
                    {s.active ? (
                      <Badge tone="success">Signed in</Badge>
                    ) : (
                      <span className="text-ink-subtle">
                        {s.revokedAt
                          ? (REVOKE_REASON[s.revokedReason ?? ''] ?? s.revokedReason ?? 'Ended')
                          : 'Expired'}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <None>No sessions.</None>
        )}
      </Section>

      <Section title="Sign-in attempts">
        {data.logins.length ? (
          <Table label="Sign-in attempts" density="compact">
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Result</TableHead>
                <TableHead>IP address</TableHead>
                <TableHead>Browser</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.logins.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="text-sm whitespace-nowrap">
                    {fmtDate(l.createdAt)}
                  </TableCell>
                  <TableCell>
                    <Badge tone={OUTCOME[l.outcome]?.tone ?? 'neutral'}>
                      {OUTCOME[l.outcome]?.label ?? l.outcome}
                    </Badge>
                  </TableCell>
                  <TableCell className="figures text-sm">{l.ipAddress ?? '—'}</TableCell>
                  <TableCell className="max-w-xs truncate text-xs text-ink-subtle">
                    {l.userAgent}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <None>No sign-ins recorded.</None>
        )}
      </Section>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-2">
        <Section title="Recent playback">
          {data.playback.length ? (
            <Table label="Recent playback" density="compact">
              <TableHeader>
                <TableRow>
                  <TableHead>Lecture</TableHead>
                  <TableHead>Started</TableHead>
                  <TableHead numeric>Minutes</TableHead>
                  <TableHead numeric>Top speed</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.playback.map((w) => (
                  <TableRow key={w.id}>
                    <TableCell className="text-sm">
                      <span className="figures mr-2 text-ink-subtle">{w.label}</span>
                      {w.title}
                    </TableCell>
                    <TableCell className="text-sm whitespace-nowrap">
                      {fmtDate(w.startedAt)}
                    </TableCell>
                    <TableCell numeric>{w.minutes}</TableCell>
                    <TableCell numeric>{w.maxRate}×</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <None>No lectures played yet.</None>
          )}
        </Section>

        <Section title="Live classes attended">
          {data.live.length ? (
            <ul className="flex flex-col border-t border-rule">
              {data.live.map((l) => (
                <li
                  key={l.id}
                  className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule py-2 text-sm"
                >
                  <Link href={`/live/${l.liveClassId}`} className="hover:underline">
                    {l.title}
                  </Link>
                  <span className="text-ink-muted">
                    {fmtDate(l.joinedAt)}
                    {l.leftAt
                      ? ` – ${new Date(l.leftAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}`
                      : ' · still connected'}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <None>No live classes attended.</None>
          )}
        </Section>
      </div>
    </div>
  );
}
