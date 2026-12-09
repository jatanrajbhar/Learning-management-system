import { Avatar, EmptyState, PageHeader, Panel, Stat, cn } from '@codeforge/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getCurrentStudent, serverJson } from '@/lib/server-api';
import { NicknameForm } from './nickname-form';

export const metadata: Metadata = { title: 'Leaderboard' };

type Search = Promise<Record<string, string | string[] | undefined>>;

interface Row {
  rank: number;
  name: string;
  points: number;
  attempts: number;
  accuracy: number;
  completed: number;
  me: boolean;
}

interface Board {
  course: { slug: string; title: string };
  period: string;
  total: number;
  top: Row[];
  me: Row | null;
  builtAt: string;
}

const monthName = (period: string) =>
  new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${period}-01T00:00:00Z`),
  );

const updated = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));

/** Leaderboard per course (SPEC §2.7): first attempts only, top 50 plus the student's own rank. */
export default async function LeaderboardPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const [current, list] = await Promise.all([
    getCurrentStudent(),
    serverJson<{ courses: { slug: string; title: string; access: { active: boolean } }[] }>(
      '/learn/courses',
    ),
  ]);
  const courses = list?.courses ?? [];
  const mine = courses.filter((c) => c.access.active);
  const slug =
    typeof params.course === 'string' && courses.some((c) => c.slug === params.course)
      ? params.course
      : (mine[0] ?? courses[0])?.slug;
  const period = params.period === 'month' ? 'month' : 'all';
  const board = slug
    ? await serverJson<Board>(
        `/learn/leaderboard?course=${encodeURIComponent(slug)}&period=${period}`,
      )
    : null;
  const href = (p: 'all' | 'month', s = slug) =>
    `/leaderboard?course=${s}${p === 'month' ? '&period=month' : ''}`;
  const meOutsideTop = board?.me && !board.top.some((r) => r.me) ? board.me : null;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Leaderboard"
        title={board?.course.title ?? 'Leaderboard'}
        description="Points from your first attempt at each test. Retakes help you learn but do not change your score."
      />

      {courses.length > 1 ? (
        <nav aria-label="Course" className="flex flex-wrap gap-2 text-sm">
          {courses.map((c) => (
            <Link
              key={c.slug}
              href={href(period, c.slug)}
              aria-current={c.slug === slug ? 'page' : undefined}
              className={cn(
                'rounded-sm border px-3 py-1.5',
                c.slug === slug
                  ? 'border-primary bg-primary-tint font-medium text-primary'
                  : 'border-rule bg-surface text-ink-muted hover:border-rule-strong hover:text-ink',
              )}
            >
              {c.title}
            </Link>
          ))}
        </nav>
      ) : null}

      {board ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="flex min-w-0 flex-col gap-6">
            {board.me ? (
              <dl
                aria-label="Your standing"
                className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-rule bg-rule sm:grid-cols-4"
              >
                {[
                  { label: 'Your rank', value: `#${board.me.rank}`, note: `of ${board.total}` },
                  {
                    label: 'Points',
                    value: String(board.me.points),
                    note: board.me.points === 1 ? 'correct answer' : 'correct answers',
                  },
                  { label: 'Accuracy', value: `${board.me.accuracy}%`, note: 'first attempts' },
                  { label: 'Sub-chapters', value: String(board.me.completed), note: 'completed' },
                ].map((item) => (
                  <Stat key={item.label} {...item} className="bg-surface p-4 md:p-5" />
                ))}
              </dl>
            ) : (
              <p className="rounded-md border border-rule bg-surface p-4 text-sm text-ink-muted">
                You appear here after your first test in this course
                {period === 'month' ? ' this month' : ''}.
              </p>
            )}

            <Panel flush aria-label="Leaderboard">
              <div className="flex min-h-12 flex-wrap items-center justify-between gap-3 border-b border-rule px-4 py-2.5 md:px-5">
                <nav aria-label="Period" className="flex gap-1 text-sm">
                  {(['all', 'month'] as const).map((p) => (
                    <Link
                      key={p}
                      href={href(p)}
                      aria-current={period === p ? 'page' : undefined}
                      className={cn(
                        'rounded-sm px-2.5 py-1',
                        period === p
                          ? 'bg-primary text-ink-inverse'
                          : 'text-ink-muted hover:bg-sunken hover:text-ink',
                      )}
                    >
                      {p === 'all' ? 'All time' : 'This month'}
                    </Link>
                  ))}
                </nav>
                <p className="text-xs text-ink-subtle">
                  {board.period === 'all' ? '' : `${monthName(board.period)} · `}
                  {board.total} {board.total === 1 ? 'student' : 'students'} · updated{' '}
                  {updated(board.builtAt)}
                </p>
              </div>
              {board.top.length ? (
                <div
                  className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-focus"
                  // Keyboard users can scroll the table sideways on small screens.
                  tabIndex={0}
                  role="region"
                  aria-label="Leaderboard table"
                >
                  <table className="w-full text-sm">
                    <caption className="sr-only">
                      Top {board.top.length} students,{' '}
                      {period === 'all' ? 'all time' : 'this month'}
                    </caption>
                    <thead>
                      <tr className="border-b border-rule text-left text-xs uppercase tracking-caps text-ink-subtle">
                        <th scope="col" className="w-16 py-2.5 pl-4 font-medium md:pl-5">
                          Rank
                        </th>
                        <th scope="col" className="py-2.5 font-medium">
                          Student
                        </th>
                        <th scope="col" className="py-2.5 pr-4 text-right font-medium sm:pr-0">
                          Points
                        </th>
                        <th
                          scope="col"
                          className="hidden py-2.5 text-right font-medium sm:table-cell"
                        >
                          Accuracy
                        </th>
                        <th
                          scope="col"
                          className="hidden py-2.5 pr-4 text-right font-medium sm:table-cell md:pr-5"
                        >
                          <abbr title="Sub-chapters completed" className="no-underline">
                            Done
                          </abbr>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...board.top, ...(meOutsideTop ? [meOutsideTop] : [])].map((r, i) => (
                        <tr
                          key={`${r.rank}-${i}`}
                          className={cn(
                            'border-b border-rule last:border-b-0',
                            r.me && 'bg-primary-tint',
                            meOutsideTop === r && 'border-t-2 border-t-rule-strong',
                          )}
                        >
                          <td className="py-2 pl-4 md:pl-5">
                            <span
                              className={cn(
                                'figures inline-flex size-7 items-center justify-center rounded-full text-xs',
                                r.rank <= 3
                                  ? 'bg-accent-tint font-medium text-accent-ink'
                                  : 'text-ink-muted',
                              )}
                            >
                              {r.rank}
                            </span>
                          </td>
                          <th scope="row" className="py-2 text-left font-normal">
                            <span className="inline-flex items-center gap-2.5">
                              <Avatar
                                name={r.name}
                                className={cn(
                                  'size-7 text-[0.6875rem]',
                                  !r.me && 'bg-sunken text-ink-muted',
                                )}
                              />
                              {r.name}
                              {r.me ? (
                                <span className="rounded-sm bg-primary px-1.5 py-0.5 text-[0.6875rem] font-medium text-ink-inverse">
                                  You
                                </span>
                              ) : null}
                            </span>
                          </th>
                          <td className="figures py-2 pr-4 text-right font-medium sm:pr-0">
                            {r.points}
                          </td>
                          <td className="figures hidden py-2 text-right text-ink-muted sm:table-cell">
                            {r.accuracy}%
                          </td>
                          <td className="figures hidden py-2 pr-4 text-right text-ink-muted sm:table-cell md:pr-5">
                            {r.completed}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-4 md:p-5">
                  <EmptyState
                    title={
                      period === 'month' ? 'No tests taken this month yet' : 'No tests taken yet'
                    }
                    description="The table fills as students take their first attempt at each test."
                  />
                </div>
              )}
            </Panel>
          </div>

          <div className="flex flex-col gap-6">
            <Panel title="How points work">
              <ul className="flex flex-col gap-3 text-sm text-ink-muted">
                <li>
                  <span className="font-medium text-ink">One point</span> for each correct answer on
                  your <em>first</em> attempt at each test.
                </li>
                <li>Retakes do not count towards the table.</li>
                <li>
                  Ties are settled by accuracy, then sub-chapters completed, then whoever reached
                  the score first.
                </li>
              </ul>
            </Panel>
            <Panel title="How your name appears">
              <div className="flex flex-col gap-4">
                <p className="text-sm text-ink-muted">
                  Other students see your first name and the initial of your surname unless you
                  choose a nickname. The same name is used in live class chat.
                </p>
                <NicknameForm nickname={current?.user.nickname ?? ''} />
              </div>
            </Panel>
          </div>
        </div>
      ) : (
        <EmptyState
          title="No courses yet"
          description="Leaderboards appear once a course is published."
        />
      )}
    </div>
  );
}
