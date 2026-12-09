import { LogoMark } from '@codeforge/ui';
import type { ReactNode } from 'react';

/** Compact, left-aligned frame for the admin sign-in steps. */
export function LoginShell({
  step,
  title,
  intro,
  children,
}: {
  step: string;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-rule bg-surface">
        <div className="mx-auto flex h-14 max-w-page items-center justify-between px-4 md:px-8">
          <p className="flex items-center gap-2.5 text-sm font-semibold">
            <LogoMark className="size-7" />
            Webwright Academy <span className="font-normal text-ink-subtle">· Admin</span>
          </p>
          <p className="eyebrow">Staff only</p>
        </div>
      </header>
      <main className="mx-auto w-full max-w-page flex-1 px-4 py-12 md:px-8 md:py-20">
        <div className="flex max-w-md flex-col gap-6">
          <div className="flex flex-col gap-2">
            <p className="eyebrow">{step}</p>
            <h1 className="text-2xl md:text-3xl">{title}</h1>
            {intro ? <div className="text-ink-muted">{intro}</div> : null}
          </div>
          {children}
        </div>
      </main>
      <footer className="border-t border-rule">
        <p className="mx-auto max-w-page px-4 py-5 text-xs text-ink-subtle md:px-8">
          © {new Date().getFullYear()} Webwright Academy. All rights reserved.
        </p>
      </footer>
    </div>
  );
}
