import type { Metadata } from 'next';
import Link from 'next/link';
import { PageTitle } from '@/components/admin-shell';
import { can } from '@/lib/can';
import { getCurrentAdmin } from '@/lib/server-api';
import { Dashboard } from './dashboard';

export const metadata: Metadata = { title: 'Overview' };

const AREAS = [
  {
    href: '/students',
    title: 'Students',
    text: 'Access, payments, progress, test answers and sign-ins.',
    permission: 'students.read',
  },
  {
    href: '/courses',
    title: 'Courses',
    text: 'Chapters, sub-chapters, videos, PDFs and quizzes.',
    permission: 'courses.read',
  },
  {
    href: '/payments',
    title: 'Payments',
    text: 'Orders, GST invoices, refunds and credit notes.',
    permission: 'payments.read',
  },
  {
    href: '/enquiries',
    title: 'Enquiries',
    text: 'Questions sent from the public site.',
    permission: 'enquiries.read',
  },
  {
    href: '/coupons',
    title: 'Coupons',
    text: 'Discount codes and their usage.',
    permission: 'coupons.read',
  },
  {
    href: '/content/legal',
    title: 'Legal pages',
    text: 'Draft, review and publish policy versions.',
    permission: 'content.write',
  },
  {
    href: '/settings',
    title: 'Settings',
    text: 'Company, GST, learning rules and security.',
    permission: 'settings.write',
  },
];

/** Overview: the dashboard for staff who may see figures (SPEC §3), then links to each area. */
export default async function AdminHome() {
  const current = await getCurrentAdmin();
  const admin = current!.admin;
  const areas = AREAS.filter((a) => can(admin.permissions, a.permission));
  const figures = can(admin.permissions, 'analytics.read');

  return (
    <>
      <PageTitle
        eyebrow="Overview"
        title={figures ? 'Dashboard' : `Signed in as ${admin.fullName}`}
      >
        {admin.fullName} · {admin.role}
      </PageTitle>
      {figures ? (
        <div className="mb-12">
          <Dashboard />
        </div>
      ) : null}
      {figures && areas.length ? (
        <h2 className="mb-3 font-sans text-base font-semibold">Areas</h2>
      ) : null}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {areas.map((a) => (
          <li
            key={a.href}
            className="rounded-md border border-rule bg-surface hover:border-rule-strong"
          >
            <Link href={a.href} className="flex h-full flex-col gap-1 rounded-md p-4">
              <span className="font-medium text-ink">{a.title}</span>
              <span className="text-sm text-ink-muted">{a.text}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
