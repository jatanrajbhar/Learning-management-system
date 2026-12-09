import { Logo, cn } from '@codeforge/ui';
import { ArrowLeft, ChevronDown } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { siteLinks } from '@/lib/links';

interface AuthShellProps {
  eyebrow?: string;
  title: string;
  intro?: ReactNode;
  /** Short, factual notes, shown folded under the form. */
  aside?: ReactNode;
  /** Shows the "Sign in / Create account" switch above the form. */
  tabs?: { active: 'login' | 'register'; next?: string };
  children: ReactNode;
}

type TermLine =
  | { kind: 'cmd'; text: string }
  | { kind: 'out'; text: string; tone?: 'ok' | 'muted' };

/** One small app, from an empty folder to a live URL: the course in six lines. */
const TERMINAL: TermLine[] = [
  { kind: 'cmd', text: 'npm create vite@latest task-board -- --template react' },
  { kind: 'cmd', text: 'npm run dev' },
  { kind: 'out', text: '  ➜  Local:   http://localhost:5173/', tone: 'muted' },
  { kind: 'cmd', text: 'curl -X POST localhost:4000/api/tasks -d \'{"title":"Ship it"}\'' },
  { kind: 'out', text: '  201 Created  {"id":42,"title":"Ship it","done":false}' },
  { kind: 'cmd', text: 'git push origin main' },
  { kind: 'out', text: '  ✓ Deployed to https://task-board.app', tone: 'ok' },
];

const INCLUDED = ['Recorded lectures', 'A test after each', 'Live classes', 'Certificate'];

/** The wide-screen panel: what the course is about, shown rather than described. */
function BrandPanel() {
  return (
    <aside
      aria-hidden
      className="relative hidden overflow-hidden bg-deep text-ink-inverse lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:justify-between lg:p-12 xl:p-14"
    >
      {/* Faint grid, like squared paper under the work. */}
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgb(245_240_230/0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgb(245_240_230/0.04)_1px,transparent_1px)] bg-[size:2.5rem_2.5rem]" />

      <a href={siteLinks.home} tabIndex={-1} className="relative self-start">
        <Logo tone="dark" tagline />
      </a>

      <div className="relative flex flex-col gap-10">
        <p className="max-w-md font-serif text-4xl font-medium leading-[1.08] xl:text-[2.75rem]">
          From an empty folder to a <span className="italic text-accent">live URL</span>, one layer
          at a time.
        </p>

        <figure className="max-w-xl overflow-hidden rounded-md border border-ink-inverse/15 bg-deep-raised shadow-[0_40px_80px_-40px_rgb(0_0_0/0.7)]">
          <figcaption className="flex items-center justify-between border-b border-ink-inverse/10 px-4 py-2.5 font-mono text-[0.7rem] text-ink-inverse/55">
            <span>~/projects/task-board</span>
            <span className="uppercase tracking-caps">terminal</span>
          </figcaption>
          <pre className="overflow-hidden px-4 py-4 font-mono text-[0.78rem] leading-relaxed">
            {TERMINAL.map((line, i) =>
              line.kind === 'cmd' ? (
                <div key={i} className="truncate">
                  <span className="select-none text-accent">$ </span>
                  <span className="text-ink-inverse">{line.text}</span>
                </div>
              ) : (
                <div
                  key={i}
                  className={cn(
                    'truncate',
                    line.tone === 'ok'
                      ? 'text-[#9fcf9f]'
                      : line.tone === 'muted'
                        ? 'text-ink-inverse/50'
                        : 'text-ink-inverse/75',
                  )}
                >
                  {line.text}
                </div>
              ),
            )}
            <div>
              <span className="select-none text-accent">$ </span>
              <span className="inline-block h-[1.05em] w-[0.55em] translate-y-[0.15em] bg-ink-inverse/80 motion-safe:animate-[caret_1.1s_steps(1)_infinite]" />
            </div>
          </pre>
        </figure>
      </div>

      <ul className="relative flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink-inverse/70">
        {INCLUDED.map((item) => (
          <li key={item} className="flex items-center gap-2">
            <span className="size-1 rounded-full bg-accent" />
            {item}
          </li>
        ))}
      </ul>
    </aside>
  );
}

function AuthTabs({ active, next }: { active: 'login' | 'register'; next?: string }) {
  const query = next && next !== '/dashboard' ? `?next=${encodeURIComponent(next)}` : '';
  const tabs = [
    { key: 'login', label: 'Sign in', href: `/login${query}` },
    { key: 'register', label: 'Create account', href: `/register${query}` },
  ] as const;
  return (
    <nav aria-label="Account" className="grid grid-cols-2 rounded-md border border-rule bg-sunken p-1">
      {tabs.map((tab) => {
        const current = tab.key === active;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={current ? 'page' : undefined}
            className={cn(
              'rounded-[0.3rem] px-3 py-2 text-center text-sm transition-colors duration-150',
              current
                ? 'bg-surface font-medium text-ink shadow-[0_1px_2px_rgb(23_20_15/0.12)]'
                : 'text-ink-muted hover:text-ink',
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Layout for sign-in, registration and password pages. */
export function AuthShell({ eyebrow, title, intro, aside, tabs, children }: AuthShellProps) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <BrandPanel />

      <div className="flex min-h-dvh min-w-0 flex-col">
        <header className="flex h-16 items-center justify-between gap-4 px-4 md:px-10">
          <a href={siteLinks.home} className="lg:invisible" aria-label="Webwright Academy, home">
            <Logo size="sm" />
          </a>
          <a
            href={siteLinks.home}
            className="inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink"
          >
            <ArrowLeft size={15} strokeWidth={1.5} aria-hidden />
            Public site
          </a>
        </header>

        <main className="flex flex-1 items-start justify-center px-4 py-8 md:items-center md:px-10 md:py-12">
          <section className="flex w-full max-w-[26rem] flex-col gap-7">
            {tabs ? <AuthTabs active={tabs.active} next={tabs.next} /> : null}
            <div className="flex flex-col gap-2">
              {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
              <h1 className="font-serif text-4xl font-semibold leading-tight">{title}</h1>
              {intro ? <div className="text-ink-muted">{intro}</div> : null}
            </div>
            {children}
            {aside}
          </section>
        </main>

        <footer className="flex flex-wrap gap-x-5 gap-y-2 px-4 py-5 text-xs text-ink-subtle md:px-10">
          <span>© {new Date().getFullYear()} Webwright Academy</span>
          <a className="hover:text-ink" href={siteLinks.terms}>
            Terms
          </a>
          <a className="hover:text-ink" href={siteLinks.privacy}>
            Privacy
          </a>
          <a className="hover:text-ink" href={siteLinks.grievance}>
            Grievance Redressal
          </a>
          <a className="hover:text-ink" href={siteLinks.contact}>
            Contact
          </a>
        </footer>
      </div>
    </div>
  );
}

/** Short facts about the form, folded away until wanted. */
export function AsideNotes({
  title,
  items,
}: {
  title: string;
  items: { term: string; detail: ReactNode }[];
}) {
  return (
    <details className="group rounded-md border border-rule bg-surface">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium text-ink [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown
          size={16}
          strokeWidth={1.5}
          aria-hidden
          className="text-ink-subtle transition-transform duration-150 group-open:rotate-180"
        />
      </summary>
      <dl className="flex flex-col divide-y divide-rule border-t border-rule px-4">
        {items.map((item) => (
          <div key={item.term} className="flex flex-col gap-1 py-3">
            <dt className="text-sm font-medium text-ink">{item.term}</dt>
            <dd className="text-sm text-ink-muted">{item.detail}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="text-primary underline decoration-rule-input underline-offset-4 hover:decoration-primary"
    >
      {children}
    </Link>
  );
}
