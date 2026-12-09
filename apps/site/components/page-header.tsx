import type { ReactNode } from 'react';
import { HeroLines } from './hero-lines';

/**
 * Page opening for inner pages: a deep-teal band, the same family as the home hero, with a
 * label, the title and a short introduction. `aside` sits to the right on wide screens (a key
 * figure, a contact detail); keep it small.
 */
export function PageHeader({
  eyebrow,
  title,
  children,
  aside,
}: {
  eyebrow: string;
  title: string;
  children?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <header className="relative isolate overflow-hidden bg-deep text-ink-inverse [--color-focus:var(--color-accent)]">
      <HeroLines />
      <div
        className={`relative mx-auto grid max-w-page gap-8 px-4 pb-12 pt-12 md:px-8 md:pb-16 md:pt-16 ${aside ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-end lg:gap-16' : ''}`}
      >
        <div className="flex max-w-3xl flex-col gap-4">
          <p className="flex items-center gap-3 font-mono text-[0.7rem] uppercase tracking-caps text-accent">
            <span className="h-px w-10 bg-accent" aria-hidden />
            {eyebrow}
          </p>
          <h1 className="font-serif text-4xl font-medium leading-[1.02] text-ink-inverse md:text-[3.75rem]">
            {title}
          </h1>
          {children ? (
            <div className="prose-reading text-ink-inverse/80 [&_a]:text-accent-tint [&_a]:decoration-accent/60 [&_strong]:text-ink-inverse">
              {children}
            </div>
          ) : null}
        </div>
        {aside ? <div className="text-ink-inverse">{aside}</div> : null}
      </div>
    </header>
  );
}

/** A small figure for a PageHeader aside: a large value over a short label. */
export function HeaderFigures({ items }: { items: Array<{ value: string; label: string }> }) {
  return (
    <dl className="grid grid-cols-2 border-t border-ink-inverse/15">
      {items.map((item, i) => (
        <div
          key={item.label}
          className={`flex flex-col gap-1 py-4 ${i % 2 ? 'border-l border-ink-inverse/15 pl-5' : 'pr-5'} ${i > 1 ? 'border-t border-ink-inverse/15' : ''}`}
        >
          <dd className="figures text-2xl text-ink-inverse">{item.value}</dd>
          <dt className="text-sm text-ink-inverse/70">{item.label}</dt>
        </div>
      ))}
    </dl>
  );
}

/**
 * One chapter of the homepage: a numbered label ("02 — Who it is for"), a large title and its
 * content. With `side`, the title block sits in a left column beside the content on wide screens
 * (and stays in view while the content scrolls). `tone="band"` sets it on espresso; `"claret"` on
 * the primary colour, for a single statement per page.
 */
export function Section({
  id,
  label,
  number,
  title,
  intro,
  side = false,
  tone = 'paper',
  action,
  children,
}: {
  id?: string;
  label: string;
  number: number;
  title?: string;
  intro?: ReactNode;
  /** Title and intro in a left column (for forms, accordions and lists). */
  side?: boolean;
  tone?: 'paper' | 'sunken' | 'band';
  /** A link beside the title, e.g. "All questions". */
  action?: ReactNode;
  children: ReactNode;
}) {
  const band = tone === 'band';
  const head = (
    <div className="flex max-w-3xl flex-col gap-5">
      <p className={`eyebrow flex items-center gap-3 ${band ? 'text-ink-inverse/70' : ''}`}>
        <span className={band ? 'text-accent' : 'text-accent-ink'}>
          {String(number).padStart(2, '0')}
        </span>
        <span aria-hidden className={`h-px w-8 ${band ? 'bg-ink-inverse/25' : 'bg-rule-strong'}`} />
        <span>{label}</span>
      </p>
      {title ? (
        <h2
          id={id ? `${id}-title` : undefined}
          className={`font-serif text-4xl font-medium leading-[1.02] md:text-[3.25rem] ${band ? 'text-ink-inverse' : ''}`}
        >
          {title}
        </h2>
      ) : null}
      {intro ? (
        <div className={`max-w-xl text-lg ${band ? 'text-ink-inverse/75' : 'text-ink-muted'}`}>
          {intro}
        </div>
      ) : null}
    </div>
  );
  return (
    <section
      id={id}
      aria-labelledby={id && title ? `${id}-title` : undefined}
      className={
        band
          ? 'bg-deep text-ink-inverse [--color-focus:var(--color-accent)]'
          : tone === 'sunken'
            ? 'border-t border-rule bg-sunken'
            : 'border-t border-rule'
      }
    >
      <div className="mx-auto max-w-page px-4 py-20 md:px-8 md:py-28">
        {side ? (
          <div className="grid gap-12 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] lg:gap-20">
            <div className="flex flex-col gap-6 lg:sticky lg:top-24 lg:self-start">
              {head}
              {action}
            </div>
            <div className="min-w-0">{children}</div>
          </div>
        ) : (
          <div className="flex flex-col gap-14">
            <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
              {head}
              {action ? <div className="shrink-0">{action}</div> : null}
            </div>
            {children}
          </div>
        )}
      </div>
    </section>
  );
}

/** "See all" style link used beside section titles. */
export function SectionLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      className="group inline-flex items-center gap-2 self-start border-b border-primary/40 pb-0.5 text-sm font-medium text-primary hover:border-primary"
    >
      {children}
      <span aria-hidden className="transition-transform group-hover:translate-x-0.5">
        →
      </span>
    </a>
  );
}
