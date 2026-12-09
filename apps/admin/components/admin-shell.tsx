'use client';

import { Avatar, cn, LogoMark } from '@codeforge/ui';
import {
  BadgePercent,
  ChartColumn,
  BookOpen,
  CircleHelp,
  ClipboardList,
  FileCheck,
  FileText,
  Inbox,
  LayoutDashboard,
  Menu,
  MessageCircleQuestion,
  MessageSquareHeart,
  Radio,
  ReceiptIndianRupee,
  ScrollText,
  Settings,
  ShieldCheck,
  Trophy,
  UserPlus,
  Users,
  SquareUser,
  X,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { can } from '@/lib/can';
import { AdminSignOut } from '@/app/(panel)/sign-out';
import { useAdmin } from './admin-context';

type NavItem = { href: string; label: string; icon: LucideIcon; permission?: string };

const NAV: { group: string; items: NavItem[] }[] = [
  { group: 'Academy', items: [{ href: '/', label: 'Overview', icon: LayoutDashboard }] },
  {
    group: 'Courses',
    items: [
      { href: '/courses', label: 'Courses', icon: BookOpen, permission: 'courses.read' },
      { href: '/faculty', label: 'Faculty', icon: SquareUser, permission: 'courses.read' },
      { href: '/coupons', label: 'Coupons', icon: BadgePercent, permission: 'coupons.read' },
      {
        href: '/quiz-analytics',
        label: 'Quiz analytics',
        icon: ChartColumn,
        permission: 'analytics.read',
      },
    ],
  },
  {
    group: 'Students',
    items: [
      { href: '/students', label: 'Students', icon: Users, permission: 'students.read' },
      {
        href: '/certificates',
        label: 'Certificates',
        icon: FileCheck,
        permission: 'students.read',
      },
      {
        href: '/doubts',
        label: 'Student questions',
        icon: MessageCircleQuestion,
        permission: 'doubts.read',
      },
      {
        href: '/feedback',
        label: 'Feedback',
        icon: MessageSquareHeart,
        permission: 'feedback.read',
      },
      { href: '/leaderboard', label: 'Leaderboard', icon: Trophy, permission: 'students.read' },
      { href: '/referrals', label: 'Referrals', icon: UserPlus, permission: 'students.read' },
      {
        href: '/data-requests',
        label: 'Data requests',
        icon: ClipboardList,
        permission: 'students.read',
      },
    ],
  },
  {
    group: 'Live',
    items: [{ href: '/live', label: 'Live classes', icon: Radio, permission: 'live.moderate' }],
  },
  {
    group: 'Sales',
    items: [
      {
        href: '/payments',
        label: 'Payments and invoices',
        icon: ReceiptIndianRupee,
        permission: 'payments.read',
      },
    ],
  },
  {
    group: 'Public site',
    items: [
      { href: '/enquiries', label: 'Enquiries', icon: Inbox, permission: 'enquiries.read' },
      {
        href: '/content/faq',
        label: 'Questions (FAQ)',
        icon: CircleHelp,
        permission: 'content.write',
      },
      {
        href: '/content/legal',
        label: 'Legal pages',
        icon: FileText,
        permission: 'content.write',
      },
    ],
  },
  {
    group: 'Administration',
    items: [
      {
        href: '/users',
        label: 'Staff and roles',
        icon: ShieldCheck,
        permission: 'admins.manage',
      },
      { href: '/audit', label: 'Audit log', icon: ScrollText, permission: 'audit.read' },
      { href: '/settings', label: 'Settings', icon: Settings, permission: 'settings.write' },
    ],
  },
];

export function AdminShell({ children }: { children: ReactNode }) {
  const admin = useAdmin();
  const pathname = usePathname();
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const menuOpen = openedOn === pathname;

  const isCurrent = (href: string) =>
    href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
  const groups = NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => !i.permission || can(admin.permissions, i.permission)),
  })).filter((g) => g.items.length);

  const nav = (
    <nav aria-label="Admin" className="flex flex-col gap-5 text-sm">
      {groups.map((g) => (
        <div key={g.group} className="flex flex-col gap-0.5">
          <p className="px-2.5 pb-1 text-[0.6875rem] font-medium uppercase tracking-caps text-ink-inverse/55">
            {g.group}
          </p>
          {g.items.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={isCurrent(href) ? 'page' : undefined}
              className="relative flex items-center gap-2.5 rounded-sm px-2.5 py-1.5 text-ink-inverse/75 hover:bg-ink-inverse/8 hover:text-ink-inverse aria-[current=page]:bg-deep-raised aria-[current=page]:font-medium aria-[current=page]:text-ink-inverse aria-[current=page]:before:absolute aria-[current=page]:before:inset-y-1.5 aria-[current=page]:before:left-0 aria-[current=page]:before:w-0.5 aria-[current=page]:before:rounded-full aria-[current=page]:before:bg-accent"
            >
              <Icon size={16} strokeWidth={1.5} aria-hidden className="shrink-0" />
              {label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      {/* Keyboard users can pass the long side menu (WCAG 2.4.1). */}
      <a
        href="#main"
        className="sr-only z-50 rounded-sm bg-primary px-4 py-2 text-ink-inverse focus:not-sr-only focus:absolute focus:left-4 focus:top-4"
      >
        Skip to content
      </a>
      {/* Dark side menu: the focus ring switches to saffron so it stays visible on deep teal. */}
      <aside className="bg-deep text-ink-inverse [--color-focus:var(--color-accent)] lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-60 lg:shrink-0 lg:flex-col">
        <div className="flex h-14 items-center justify-between gap-3 px-4 lg:h-16 lg:px-5">
          <Link href="/" className="flex items-center gap-2.5" aria-label="Webwright Academy admin, overview">
            <LogoMark className="size-8" />
            <span className="font-serif text-lg font-semibold tracking-tight text-ink-inverse">Webwright</span>
            <span className="rounded-sm bg-accent px-1.5 py-px text-[0.625rem] font-semibold uppercase tracking-caps text-ink">
              Admin
            </span>
          </Link>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-sm border border-ink-inverse/30 px-2.5 py-1 text-sm lg:hidden"
            aria-expanded={menuOpen}
            aria-controls="admin-nav"
            onClick={() => setOpenedOn(menuOpen ? null : pathname)}
          >
            {menuOpen ? (
              <X size={16} strokeWidth={1.5} aria-hidden />
            ) : (
              <Menu size={16} strokeWidth={1.5} aria-hidden />
            )}
            {menuOpen ? 'Close' : 'Menu'}
          </button>
        </div>
        <div
          id="admin-nav"
          className={cn(
            'flex-1 flex-col overflow-y-auto px-2.5 pb-4 pt-2 lg:flex',
            menuOpen ? 'flex' : 'hidden',
          )}
        >
          {nav}
        </div>
        <div
          className={cn(
            'items-center gap-3 border-t border-ink-inverse/15 px-4 py-4 lg:flex',
            menuOpen ? 'flex' : 'hidden',
          )}
        >
          <Avatar name={admin.fullName} className="bg-accent text-ink" />
          <div className="flex min-w-0 flex-col">
            <p className="truncate text-sm text-ink-inverse">{admin.fullName}</p>
            <p className="truncate text-xs text-ink-inverse/65">{admin.role}</p>
          </div>
          <AdminSignOut className="ml-auto shrink-0 whitespace-nowrap self-center text-xs text-ink-inverse/80 hover:text-ink-inverse" />
        </div>
      </aside>
      <main id="main" className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}

/** Page heading with optional actions on the right. */
export function PageTitle({
  eyebrow,
  title,
  children,
  actions,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
        <h1 className="text-2xl md:text-[1.75rem]">{title}</h1>
        {children ? <div className="max-w-3xl text-ink-muted">{children}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

/** One block of a page: a bordered card with a short heading and optional actions. */
export function Panel({
  title,
  description,
  actions,
  children,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        'flex flex-col gap-4 rounded-md border border-rule bg-surface p-4 md:p-5',
        className,
      )}
    >
      <div className="flex flex-col gap-2 border-b border-rule pb-3 md:flex-row md:items-start md:justify-between">
        <div className="flex flex-col gap-1">
          <h2 className="font-sans text-base font-semibold tracking-normal">{title}</h2>
          {description ? <p className="max-w-3xl text-sm text-ink-muted">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}
