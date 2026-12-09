import type { SVGProps } from 'react';
import { cn } from '../lib/cn';

/**
 * Webwright Academy brand mark: a W drawn as two pairs of code slashes (\/\/) with a spark over
 * the middle apex — the "wright", someone who makes things, at work on the web. The same
 * drawing is the favicon (app/icon.svg in each app), so keep the two in step.
 *
 * Colours are fixed brand values rather than theme tokens, so the mark is identical on the
 * public site, the student platform and the admin panel.
 */
export function LogoMark({ className, title, ...props }: SVGProps<SVGSVGElement> & { title?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      className={cn('size-9 shrink-0', className)}
      {...props}
    >
      {title ? <title>{title}</title> : null}
      <rect width="40" height="40" rx="9" fill="#17140f" />
      <rect x="0.75" y="0.75" width="38.5" height="38.5" rx="8.25" fill="none" stroke="#c9a45c" strokeOpacity="0.35" strokeWidth="1.5" />
      <path
        d="M8.5 13 13.75 28.5 20 17.5 26.25 28.5 31.5 13"
        fill="none"
        stroke="#c9a45c"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="20" cy="10.25" r="2.1" fill="#f5f0e6" />
    </svg>
  );
}

export interface LogoProps {
  /** The surface the logo sits on: "dark" uses inverse ink for the wordmark. */
  tone?: 'light' | 'dark';
  /** Show the small "Full-stack web development" line under the name. */
  tagline?: boolean;
  /** "sm" for narrow sidebars, "lg" for footers and wide panels. */
  size?: 'sm' | 'md' | 'lg';
  /** Text after the name in small caps, such as "Admin". */
  suffix?: string;
  className?: string;
  markClassName?: string;
}

/** Mark plus wordmark. Decorative: wrap it in a link with an aria-label naming the destination. */
export function Logo({
  tone = 'light',
  tagline = false,
  size = 'md',
  suffix,
  className,
  markClassName,
}: LogoProps) {
  const dark = tone === 'dark';
  return (
    <span className={cn('inline-flex items-center', size === 'sm' ? 'gap-2.5' : 'gap-3', className)}>
      <LogoMark
        className={cn(size === 'sm' && 'size-8', size === 'lg' && 'size-12', markClassName)}
      />
      <span className="flex flex-col leading-none">
        <span className="flex items-baseline gap-2 whitespace-nowrap">
          <span
            className={cn(
              'font-serif font-semibold tracking-tight',
              size === 'sm' ? 'text-lg' : size === 'lg' ? 'text-[1.75rem]' : 'text-xl',
              dark ? 'text-ink-inverse' : 'text-ink',
            )}
          >
            Webwright
            <span className={cn('font-normal italic', dark ? 'text-accent' : 'text-accent-ink')}>
              {' '}
              Academy
            </span>
          </span>
          {suffix ? (
            <span className="rounded-sm bg-accent px-1.5 py-px font-sans text-[0.625rem] font-semibold uppercase tracking-caps text-ink">
              {suffix}
            </span>
          ) : null}
        </span>
        {tagline ? (
          <span
            className={cn(
              'mt-1 font-mono text-[0.6rem] uppercase tracking-caps',
              dark ? 'text-ink-inverse/55' : 'text-ink-subtle',
            )}
          >
            Full-stack web development
          </span>
        ) : null}
      </span>
    </span>
  );
}
