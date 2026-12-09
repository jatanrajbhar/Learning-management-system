'use client';

import { Button, Logo, cn } from '@codeforge/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { LEARN_URL, NAV } from '@/lib/site';

export function SiteHeader() {
  const pathname = usePathname();
  // The menu remembers the page it was opened on, so it closes by itself after navigating.
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const open = openedOn === pathname;

  const isCurrent = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <header className="sticky top-0 z-40 border-b border-ink-inverse/10 bg-deep text-ink-inverse [--color-focus:var(--color-accent)]">
      <div className="mx-auto flex h-16 max-w-page items-center justify-between gap-6 px-4 md:px-8">
        <Link href="/" className="flex items-center" aria-label="Webwright Academy, home">
          <Logo tone="dark" tagline />
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-7 lg:flex">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isCurrent(item.href) ? 'page' : undefined}
              className="py-1 text-sm text-ink-inverse/70 transition-colors hover:text-ink-inverse aria-[current=page]:text-ink-inverse aria-[current=page]:underline aria-[current=page]:decoration-accent aria-[current=page]:decoration-1 aria-[current=page]:underline-offset-[8px]"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-4 lg:flex">
          <a
            href={`${LEARN_URL}/login`}
            className="text-sm text-ink-inverse/70 transition-colors hover:text-ink-inverse"
          >
            Sign in
          </a>
          <Button asChild size="sm" variant="accent" className="px-4">
            <Link href="/pricing">Enrol</Link>
          </Button>
        </div>

        <button
          type="button"
          className="rounded-sm border border-ink-inverse/30 px-3 py-1.5 text-sm font-medium text-ink-inverse lg:hidden"
          aria-expanded={open}
          aria-controls="mobile-nav"
          onClick={() => setOpenedOn(open ? null : pathname)}
        >
          {open ? 'Close' : 'Menu'}
        </button>
      </div>

      <nav
        id="mobile-nav"
        aria-label="Main"
        className={cn(
          'border-t border-ink-inverse/10 lg:hidden',
          open ? 'block animate-fade-in' : 'hidden',
        )}
      >
        <ul className="mx-auto flex max-w-page flex-col px-4 md:px-8">
          {NAV.map((item) => (
            <li key={item.href} className="border-b border-ink-inverse/10">
              <Link
                href={item.href}
                aria-current={isCurrent(item.href) ? 'page' : undefined}
                className="block py-3 font-serif text-2xl font-medium text-ink-inverse aria-[current=page]:italic aria-[current=page]:text-accent"
              >
                {item.label}
              </Link>
            </li>
          ))}
          <li className="border-b border-ink-inverse/10">
            <Link href="/verify" className="block py-3 font-serif text-2xl font-medium text-ink-inverse">
              Verify a certificate
            </Link>
          </li>
          <li className="flex gap-3 py-4">
            <Button asChild variant="accent" className="flex-1">
              <Link href="/pricing">Enrol</Link>
            </Button>
            <Button asChild variant="inverse" className="flex-1">
              <a href={`${LEARN_URL}/login`}>Sign in</a>
            </Button>
          </li>
        </ul>
      </nav>
    </header>
  );
}
