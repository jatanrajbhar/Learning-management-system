'use client';

import { Avatar, cn, Dialog, DialogContent, DialogTrigger, Logo } from '@codeforge/ui';
import {
  Award,
  BookOpen,
  CircleHelp,
  FileLock2,
  House,
  LayoutList,
  type LucideIcon,
  Megaphone,
  Menu,
  MessageCircleQuestion,
  MessageSquareHeart,
  NotebookPen,
  Radio,
  Receipt,
  ShieldCheck,
  TrendingUp,
  Trophy,
  UserPlus,
  UserRound,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { SignOutButton } from '@/app/(app)/sign-out-button';
import { siteLinks } from '@/lib/links';

interface Item {
  href: string;
  label: string;
  icon: LucideIcon;
}

const HOME: Item = { href: '/dashboard', label: 'Home', icon: House };
const COURSES: Item = { href: '/courses', label: 'Courses', icon: BookOpen };
const LIVE: Item = { href: '/live', label: 'Live classes', icon: Radio };
const BOARD: Item = { href: '/leaderboard', label: 'Leaderboard', icon: Trophy };

const MAIN: Item[] = [
  HOME,
  COURSES,
  { href: '/progress', label: 'My progress', icon: TrendingUp },
  LIVE,
  BOARD,
  { href: '/certificates', label: 'Certificates', icon: Award },
];
/** Things that help a student study, rather than places they study in. */
const STUDY: Item[] = [
  { href: '/notes', label: 'My notes', icon: NotebookPen },
  { href: '/doubts', label: 'Ask faculty', icon: MessageCircleQuestion },
  { href: '/announcements', label: 'Announcements', icon: Megaphone },
  { href: '/help', label: 'Help centre', icon: CircleHelp },
];
const ACCOUNT: Item[] = [
  { href: '/account/profile', label: 'Your profile', icon: UserRound },
  { href: '/feedback', label: 'Give feedback', icon: MessageSquareHeart },
  { href: '/referrals', label: 'Refer a colleague', icon: UserPlus },
  { href: '/account/orders', label: 'Orders and invoices', icon: Receipt },
  { href: '/account/security', label: 'Password and devices', icon: ShieldCheck },
  { href: '/account/privacy', label: 'Your data', icon: FileLock2 },
];
/** The phone tab bar: the four places students go most, and "More" for the rest. */
const TABS: Item[] = [HOME, COURSES, LIVE, BOARD];

function useActive() {
  const pathname = usePathname();
  return (href: string) => pathname === href || pathname.startsWith(`${href}/`);
}

function NavLink({ item, onNavigate }: { item: Item; onNavigate?: () => void }) {
  const active = useActive()(item.href);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex items-center gap-3 rounded-sm px-3 py-2 text-sm transition-colors duration-150',
        active
          ? 'bg-primary-tint font-medium text-primary'
          : 'text-ink-muted hover:bg-sunken hover:text-ink',
      )}
    >
      <Icon size={18} strokeWidth={1.5} aria-hidden className="shrink-0" />
      {item.label}
    </Link>
  );
}

function Wordmark() {
  return (
    <Link href="/dashboard" className="flex items-center" aria-label="Webwright Academy, dashboard">
      <Logo size="sm" />
    </Link>
  );
}

function Account({ name, email }: { name: string; email: string }) {
  return (
    <div className="flex items-center gap-3 px-3">
      <Avatar name={name} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink">{name}</p>
        <p className="truncate text-xs text-ink-subtle">{email}</p>
      </div>
    </div>
  );
}

/**
 * The signed-in frame for LEARN: a sidebar on desktop; on phones a top bar and a bottom tab bar
 * with the four main places, plus "More" for account pages.
 */
export function AppShell({
  user,
  children,
}: {
  user: { fullName: string; email: string };
  children: ReactNode;
}) {
  const active = useActive();
  const [moreOpen, setMoreOpen] = useState(false);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <a
        href="#main"
        className="sr-only z-50 rounded-sm bg-primary px-4 py-2 text-ink-inverse focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="hidden border-r border-rule bg-surface lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col">
        <div className="flex h-16 items-center px-5">
          <Wordmark />
        </div>
        <nav aria-label="Main" className="flex flex-1 flex-col gap-6 overflow-y-auto px-3 py-4">
          <div className="flex flex-col gap-0.5">
            {MAIN.map((item) => (
              <NavLink key={item.href} item={item} />
            ))}
          </div>
          <div className="flex flex-col gap-0.5">
            <p className="eyebrow px-3 pb-1.5">Study tools</p>
            {STUDY.map((item) => (
              <NavLink key={item.href} item={item} />
            ))}
          </div>
          <div className="flex flex-col gap-0.5">
            <p className="eyebrow px-3 pb-1.5">Account</p>
            {ACCOUNT.map((item) => (
              <NavLink key={item.href} item={item} />
            ))}
          </div>
        </nav>
        <div className="flex flex-col gap-3 border-t border-rule py-4">
          <Account name={user.fullName} email={user.email} />
          <div className="px-3">
            <SignOutButton className="w-full justify-start" />
          </div>
        </div>
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col">
        {/* Phone and tablet top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-rule bg-canvas/95 px-4 backdrop-blur-[2px] lg:hidden">
          <Wordmark />
          <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
            <DialogTrigger asChild>
              <button
                type="button"
                className="inline-flex size-9 items-center justify-center rounded-sm text-ink hover:bg-sunken"
                aria-label="Account and more"
              >
                <Menu size={20} strokeWidth={1.5} aria-hidden />
              </button>
            </DialogTrigger>
            <DialogContent title="Menu" size="sm">
              <div className="flex flex-col gap-5">
                <Account name={user.fullName} email={user.email} />
                <nav aria-label="All pages" className="flex flex-col gap-0.5">
                  {[...MAIN, ...STUDY, ...ACCOUNT].map((item) => (
                    <NavLink key={item.href} item={item} onNavigate={() => setMoreOpen(false)} />
                  ))}
                </nav>
                <SignOutButton className="self-start" />
              </div>
            </DialogContent>
          </Dialog>
        </header>

        <main
          id="main"
          className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-6 md:px-8 md:pt-10 lg:pb-12"
        >
          {children}
        </main>

        <footer className="mx-auto hidden w-full max-w-6xl flex-wrap gap-x-5 gap-y-2 border-t border-rule px-4 py-5 text-xs text-ink-subtle md:px-8 lg:flex">
          <span>© {new Date().getFullYear()} Webwright Academy. All rights reserved.</span>
          <a className="hover:text-ink" href={siteLinks.terms}>
            Terms of Use
          </a>
          <a className="hover:text-ink" href={siteLinks.privacy}>
            Privacy Policy
          </a>
          <a className="hover:text-ink" href={siteLinks.grievance}>
            Grievance Redressal
          </a>
        </footer>

        {/* Phone tab bar */}
        <nav
          aria-label="Main"
          className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-rule bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          {TABS.map((item) => {
            const Icon = item.icon;
            const on = active(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={on ? 'page' : undefined}
                className={cn(
                  'flex flex-col items-center gap-1 py-2.5 text-[0.6875rem] leading-none',
                  on ? 'font-medium text-primary' : 'text-ink-subtle',
                )}
              >
                <Icon size={20} strokeWidth={1.5} aria-hidden />
                {item.label === 'Live classes' ? 'Live' : item.label}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className="flex flex-col items-center gap-1 py-2.5 text-[0.6875rem] leading-none text-ink-subtle"
          >
            <LayoutList size={20} strokeWidth={1.5} aria-hidden />
            More
          </button>
        </nav>
      </div>
    </div>
  );
}
