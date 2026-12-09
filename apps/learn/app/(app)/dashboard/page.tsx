import { Alert, Button, EmptyState, Panel, PanelList, ProgressBar, Stat } from '@codeforge/ui';
import { ArrowRight, CalendarDays, CirclePlay, Megaphone } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { DateBlock } from '@/components/date-block';
import { formatTime } from '@/components/player/media';
import { longDate, shortDate } from '@/lib/billing';
import { getCurrentStudent, serverJson } from '@/lib/server-api';
import { CopyCode } from './copy-code';
import { VerifyEmailBanner } from './verify-email-banner';

export const metadata: Metadata = { title: 'Home' };

type Search = Promise<Record<string, string | string[] | undefined>>;

interface Dashboard {
  courses: {
    slug: string;
    title: string;
    validUntil: string;
    progress: { completedRequired: number; totalRequired: number; percent: number };
    next: { id: string; label: string; title: string } | null;
    chapters: { position: number; title: string; total: number; completed: number }[];
  }[];
  continueWatching: {
    subChapterId: string;
    courseSlug: string;
    courseTitle: string;
    label: string;
    title: string;
    lastPositionSec: number;
    durationSec: number | null;
    videoCompleted: boolean;
  }[];
  recentScores: {
    subChapterId: string;
    courseSlug: string;
    label: string;
    title: string;
    attemptNumber: number;
    correctCount: number;
    passed: boolean;
    completedAt: string;
  }[];
  upcomingLive: {
    id: string;
    title: string;
    scheduledStartAt: string;
    scheduledDurationMin: number;
    status: string;
  }[];
  announcements: { id: string; title: string; body: string; publishedAt: string }[];
  certificates: { number: string; issuedAt: string; courseTitle: string }[];
  certificateNameNeeded: boolean;
  leaderboard: {
    courseSlug: string;
    courseTitle: string;
    total: number;
    rank: number | null;
    points: number;
  }[];
}

const ist = (opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...opts });
const weekdayTime = ist({ weekday: 'long', hour: 'numeric', minute: '2-digit' });
const todayLine = ist({ weekday: 'long', day: 'numeric', month: 'long' });

function greeting(now: Date) {
  const hour = Number(ist({ hour: 'numeric', hourCycle: 'h23' }).format(now));
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

/** Student home (SPEC §2.12): where you are, what to do next, and what is coming up. */
export default async function DashboardPage({ searchParams }: { searchParams: Search }) {
  const current = await getCurrentStudent();
  if (!current) redirect('/login');
  const { welcome } = await searchParams;
  const [data, doubts] = await Promise.all([
    serverJson<Dashboard>('/learn/dashboard'),
    // A failure here must never break the dashboard: it only drives a small notice.
    serverJson<{ counts: Record<string, number> }>('/learn/doubts').catch(() => null),
  ]);
  const repliesWaiting = doubts?.counts.ANSWERED ?? 0;
  const firstName = current.user.fullName.split(/\s+/)[0];
  const now = new Date();
  const main = data?.courses[0] ?? null;
  const others = data?.courses.slice(1) ?? [];

  const totals = (data?.courses ?? []).reduce(
    (t, c) => ({
      done: t.done + c.progress.completedRequired,
      all: t.all + c.progress.totalRequired,
    }),
    { done: 0, all: 0 },
  );
  const scores = data?.recentScores ?? [];
  const average = scores.length
    ? Math.round((scores.reduce((s, a) => s + a.correctCount, 0) / (scores.length * 3)) * 100)
    : null;
  const rank = data?.leaderboard.find((l) => l.rank !== null) ?? null;
  const live = data?.upcomingLive[0] ?? null;

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <p className="text-sm text-ink-subtle">{todayLine.format(now)}</p>
        <h1 className="text-2xl md:text-3xl">
          {welcome === '1' ? `Welcome, ${firstName}` : `${greeting(now)}, ${firstName}`}
        </h1>
      </header>

      {!current.user.emailVerified ? <VerifyEmailBanner email={current.user.email} /> : null}
      {repliesWaiting > 0 ? (
        <Alert tone="info" title={repliesWaiting === 1 ? 'A reply from the faculty' : 'Replies from the faculty'}>
          {repliesWaiting === 1
            ? 'The faculty have answered one of your questions.'
            : `The faculty have answered ${repliesWaiting} of your questions.`}{' '}
          <Link href="/doubts" className="underline underline-offset-4">
            Read the reply
          </Link>
        </Alert>
      ) : null}
      {data?.certificateNameNeeded ? (
        <Alert tone="success" title="Course complete">
          Confirm the spelling of your name and your certificate is issued at once.{' '}
          <Link href="/certificates" className="font-medium">
            Confirm your name
          </Link>
        </Alert>
      ) : null}

      {main ? (
        <section
          aria-labelledby="continue-title"
          className="grid gap-6 rounded-md border border-rule bg-surface p-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:gap-10 md:p-7"
        >
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <p className="eyebrow">{main.next ? 'Continue learning' : 'Course complete'}</p>
              <h2 id="continue-title" className="text-xl md:text-2xl">
                <Link href={`/courses/${main.slug}`} className="hover:text-primary">
                  {main.title}
                </Link>
              </h2>
              {main.next ? (
                <p className="text-ink-muted">
                  Next: <span className="figures text-ink-subtle">{main.next.label}</span>{' '}
                  <span className="text-ink">{main.next.title}</span>
                </p>
              ) : (
                <p className="text-ink-muted">You have completed every sub-chapter.</p>
              )}
            </div>
            <div className="flex max-w-lg flex-col gap-2">
              <ProgressBar value={main.progress.percent} label={`${main.title} progress`} />
              <p className="flex flex-wrap justify-between gap-x-4 text-xs text-ink-subtle">
                <span>
                  <span className="figures text-ink">
                    {main.progress.completedRequired}/{main.progress.totalRequired}
                  </span>{' '}
                  sub-chapters · <span className="figures">{main.progress.percent}%</span>
                </span>
                <span>Access until {longDate(main.validUntil)}</span>
              </p>
            </div>
          </div>
          {main.next ? (
            <Button asChild size="lg" className="h-auto max-w-full gap-2 py-3 whitespace-normal">
              <Link href={`/courses/${main.slug}/${main.next.id}`}>
                <CirclePlay size={18} strokeWidth={1.5} aria-hidden />
                Resume {main.next.label}
              </Link>
            </Button>
          ) : (
            <Button asChild size="lg" variant="secondary">
              <Link href="/certificates">View certificate</Link>
            </Button>
          )}
        </section>
      ) : (
        <EmptyState
          title="Start with a course"
          description="Lectures, study PDFs and tests appear here once you subscribe."
          action={
            <Button asChild>
              <Link href="/courses">See courses</Link>
            </Button>
          }
        />
      )}

      {main ? (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-6 border-y border-rule py-5 md:grid-cols-4">
          <Stat
            label="Sub-chapters done"
            value={`${totals.done}/${totals.all}`}
            note={`${others.length + 1} ${others.length ? 'courses' : 'course'}`}
          />
          <Stat
            label="Recent test average"
            value={average === null ? '—' : `${average}%`}
            note={scores.length ? `last ${scores.length} tests` : 'no tests yet'}
          />
          <Stat
            label="Leaderboard"
            value={rank?.rank ? `#${rank.rank}` : '—'}
            note={rank?.rank ? `of ${rank.total} · ${rank.points} points` : 'after your first test'}
          />
          <Stat
            label="Certificates"
            value={data?.certificates.length ?? 0}
            note={data?.certificates[0] ? data.certificates[0].number : 'none yet'}
          />
        </dl>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {data?.continueWatching.length ? (
            <Panel title="Pick up where you left off" flush>
              <PanelList>
                {data.continueWatching.map((c) => {
                  const pct = c.durationSec ? (c.lastPositionSec / c.durationSec) * 100 : 0;
                  return (
                    <li key={c.subChapterId}>
                      <Link
                        href={`/courses/${c.courseSlug}/${c.subChapterId}`}
                        className="group flex items-center gap-4 px-4 py-3.5 hover:bg-sunken/50 md:px-5"
                      >
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-sm bg-primary-tint text-primary">
                          <CirclePlay size={18} strokeWidth={1.5} aria-hidden />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                          <span className="truncate text-sm font-medium">
                            <span className="figures mr-2 font-normal text-ink-subtle">
                              {c.label}
                            </span>
                            {c.title}
                          </span>
                          {c.videoCompleted ? (
                            <span className="text-xs text-accent-ink">
                              Lecture watched — test to take
                            </span>
                          ) : (
                            <span className="flex items-center gap-3">
                              <ProgressBar
                                value={pct}
                                label={`${c.title} watched`}
                                size="sm"
                                className="max-w-40"
                              />
                              <span className="figures text-xs text-ink-subtle">
                                {formatTime(c.lastPositionSec)}
                                {c.durationSec ? ` / ${formatTime(c.durationSec)}` : ''}
                              </span>
                            </span>
                          )}
                        </span>
                        <ArrowRight
                          size={16}
                          strokeWidth={1.5}
                          aria-hidden
                          className="shrink-0 text-ink-subtle transition-transform duration-150 group-hover:translate-x-0.5"
                        />
                      </Link>
                    </li>
                  );
                })}
              </PanelList>
            </Panel>
          ) : null}

          {main ? (
            <Panel
              title="Chapters"
              flush
              action={
                <Link href={`/courses/${main.slug}`} className="text-primary hover:underline">
                  Full outline
                </Link>
              }
            >
              <PanelList>
                {main.chapters.map((ch) => {
                  const done = ch.total > 0 && ch.completed === ch.total;
                  return (
                    <li
                      key={ch.position}
                      className="grid grid-cols-[2.25rem_minmax(0,1fr)_7rem] items-center gap-3 px-4 py-3 md:px-5"
                    >
                      <span className="figures text-sm text-ink-subtle">
                        {String(ch.position).padStart(2, '0')}
                      </span>
                      <span className="truncate text-sm">{ch.title}</span>
                      <span className="flex items-center gap-2">
                        <ProgressBar
                          value={ch.total ? (ch.completed / ch.total) * 100 : 0}
                          label={`Chapter ${ch.position} progress`}
                          size="sm"
                          tone={done ? 'success' : 'primary'}
                        />
                        <span className="figures w-8 shrink-0 text-right text-xs text-ink-subtle">
                          {ch.completed}/{ch.total}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </PanelList>
            </Panel>
          ) : null}

          {scores.length ? (
            <Panel title="Recent tests" flush>
              <PanelList>
                {scores.map((s) => (
                  <li key={`${s.subChapterId}-${s.attemptNumber}`}>
                    <Link
                      href={`/courses/${s.courseSlug}/${s.subChapterId}`}
                      className="flex items-center gap-4 px-4 py-3 hover:bg-sunken/50 md:px-5"
                    >
                      <span
                        className={`figures inline-flex w-11 shrink-0 justify-center rounded-sm py-1 text-sm ${s.passed ? 'bg-success-tint text-success' : 'bg-error-tint text-error'}`}
                      >
                        {s.correctCount}/3
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm">
                        <span className="figures mr-2 text-ink-subtle">{s.label}</span>
                        {s.title}
                        {s.attemptNumber > 1 ? (
                          <span className="ml-2 text-xs text-ink-subtle">
                            attempt {s.attemptNumber}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 text-xs text-ink-subtle">
                        {shortDate(s.completedAt)}
                      </span>
                    </Link>
                  </li>
                ))}
              </PanelList>
            </Panel>
          ) : null}

          {others.length ? (
            <Panel title="Your other courses" flush>
              <PanelList>
                {others.map((c) => (
                  <li key={c.slug} className="flex flex-col gap-2 px-4 py-3.5 md:px-5">
                    <div className="flex items-baseline justify-between gap-3">
                      <Link href={`/courses/${c.slug}`} className="font-medium hover:text-primary">
                        {c.title}
                      </Link>
                      <span className="figures text-xs text-ink-subtle">{c.progress.percent}%</span>
                    </div>
                    <ProgressBar
                      value={c.progress.percent}
                      label={`${c.title} progress`}
                      size="sm"
                    />
                  </li>
                ))}
              </PanelList>
            </Panel>
          ) : null}
        </div>

        <aside className="flex min-w-0 flex-col gap-6" aria-label="Coming up">
          <Panel
            title="Next live class"
            action={
              <Link href="/live" className="text-primary hover:underline">
                All
              </Link>
            }
          >
            {live ? (
              <Link href={`/live/${live.id}`} className="group flex gap-4">
                <DateBlock iso={live.scheduledStartAt} />
                <span className="flex min-w-0 flex-col gap-1">
                  {live.status === 'LIVE' ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-error">
                      <span className="size-1.5 rounded-full bg-error" aria-hidden />
                      Live now
                    </span>
                  ) : null}
                  <span className="text-sm font-medium group-hover:text-primary">{live.title}</span>
                  <span className="text-xs text-ink-subtle">
                    {weekdayTime.format(new Date(live.scheduledStartAt))} ·{' '}
                    {live.scheduledDurationMin} min
                  </span>
                </span>
              </Link>
            ) : (
              <p className="flex items-center gap-2 text-sm text-ink-subtle">
                <CalendarDays size={16} strokeWidth={1.5} aria-hidden />
                No live class scheduled.
              </p>
            )}
          </Panel>

          {data?.announcements.length ? (
            <Panel
              title="Announcements"
              flush
              action={
                <Link href="/announcements" className="text-sm text-primary underline underline-offset-4">
                  All
                </Link>
              }
            >
              <PanelList>
                {data.announcements.map((a) => (
                  <li key={a.id} className="flex gap-3 px-4 py-3.5 md:px-5">
                    <Megaphone
                      size={16}
                      strokeWidth={1.5}
                      aria-hidden
                      className="mt-0.5 shrink-0 text-accent"
                    />
                    <div className="flex min-w-0 flex-col gap-1">
                      <p className="text-sm font-medium">{a.title}</p>
                      <p className="line-clamp-3 text-sm whitespace-pre-line text-ink-muted">
                        {a.body}
                      </p>
                      <p className="text-xs text-ink-subtle">{shortDate(a.publishedAt)}</p>
                    </div>
                  </li>
                ))}
              </PanelList>
            </Panel>
          ) : null}

          <Panel title="Refer a colleague" tone="sunken">
            <div className="flex flex-col gap-3">
              <p className="text-sm text-ink-muted">They enter your code when they register.</p>
              <CopyCode code={current.user.referralCode} />
              <Link href="/referrals" className="text-sm text-primary hover:underline">
                See your referrals
              </Link>
            </div>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
