import { Logo } from '@codeforge/ui';
import Link from 'next/link';
import { getLegalList, getSiteInfo } from '@/lib/api';
import { LEARN_URL, SOCIAL } from '@/lib/site';
import { CookieSettingsButton } from './cookie-consent';

const COURSE_LINKS = [
  { href: '/courses', label: 'Courses' },
  { href: '/faculty', label: 'Faculty' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/faq', label: 'Questions' },
  { href: '/verify', label: 'Verify a certificate' },
  { href: '/contact', label: 'Contact' },
];

const KEY_LEGAL = ['terms', 'privacy', 'refund', 'grievance'];

/** Seeded settings like "[GSTIN] (placeholder)" are not real details yet. */
const isReal = (value: string | undefined): value is string =>
  Boolean(value && !/\[|\(placeholder\)/i.test(value));

/** Placeholder settings are shown as such, never as if they were real details. */
function detail(value: string | undefined, label: string) {
  if (!isReal(value)) return <span className="text-ink-inverse/55">{label} to be added</span>;
  return value;
}

export async function SiteFooter() {
  const [info, legal] = await Promise.all([getSiteInfo(), getLegalList()]);
  const officer = info?.grievanceOfficer;

  return (
    <footer className="bg-deep text-ink-inverse [--color-focus:var(--color-accent)]">
      <div className="mx-auto grid max-w-page gap-10 px-4 py-16 sm:grid-cols-2 md:px-8 lg:grid-cols-[1.4fr_1fr_1.2fr_1.2fr]">
        <div className="flex flex-col gap-3">
          <Logo tone="dark" size="lg" />
          <p className="text-sm text-ink-inverse/70">
            Courses in full-stack web development, from JavaScript to deployment.
          </p>
          <a
            className="text-sm text-accent underline underline-offset-4"
            href={`mailto:${info?.supportEmail ?? 'support@webwrightacademy.com'}`}
          >
            {info?.supportEmail ?? 'support@webwrightacademy.com'}
          </a>
          <a className="text-sm text-ink-inverse/70 hover:text-ink-inverse" href={`${LEARN_URL}/login`}>
            Student sign in
          </a>
        </div>

        <nav aria-label="Academy" className="flex flex-col gap-2 text-sm">
          <p className="mb-1 font-mono text-xs uppercase tracking-caps text-accent">Academy</p>
          {COURSE_LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="text-ink-inverse/70 hover:text-ink-inverse">
              {l.label}
            </Link>
          ))}
        </nav>

        <nav aria-label="Legal" className="flex flex-col gap-2 text-sm">
          <p className="mb-1 font-mono text-xs uppercase tracking-caps text-accent">Legal</p>
          {/* The pages people look for; the full list is one click away. */}
          {legal
            .filter((d) => KEY_LEGAL.includes(d.slug))
            .map((d) => (
              <Link
                key={d.slug}
                href={`/legal/${d.slug}`}
                className="text-ink-inverse/70 hover:text-ink-inverse"
              >
                {d.title}
              </Link>
            ))}
          <Link href="/legal" className="text-accent hover:underline">
            All {legal.length || ''} policies
          </Link>
          <CookieSettingsButton />
        </nav>

        <div className="flex flex-col gap-2 text-sm">
          <p className="mb-1 font-mono text-xs uppercase tracking-caps text-accent">Grievance Officer</p>
          <p className="text-ink-inverse">{detail(officer?.name, 'Name')}</p>
          {officer?.email ? (
            <a
              className="text-accent underline underline-offset-4"
              href={`mailto:${officer.email}`}
            >
              {officer.email}
            </a>
          ) : null}
          <p className="text-ink-inverse/70">{detail(officer?.phone, 'Phone')}</p>
          <p className="text-ink-inverse/55">
            Acknowledged within 48 hours, resolved within one month.
          </p>
        </div>
      </div>

      <div className="border-t border-ink-inverse/10">
        <div className="mx-auto flex max-w-page flex-col gap-3 px-4 py-6 text-xs text-ink-inverse/55 md:flex-row md:items-start md:justify-between md:px-8">
          <div className="flex flex-col gap-1">
            <p>© {new Date().getFullYear()} Webwright Academy. All rights reserved.</p>
            <p>
              {info && !info.isPlaceholder ? info.legalName : 'Jatan Rajbhar'}
              {' · '}GSTIN{' '}
              {isReal(info?.gstin) ? <span className="figures">{info.gstin}</span> : 'to be added'}
            </p>
            <p>{detail(info?.address, 'Registered address')}</p>
          </div>
          <div className="flex flex-col gap-1 md:items-end">
            <p>
              Educational content only, not professional advice.{' '}
              <Link
                href="/legal/disclaimer"
                className="underline underline-offset-4 hover:text-ink-inverse"
              >
                Read the disclaimer
              </Link>
              .
            </p>
            {SOCIAL.length ? (
              <p className="flex gap-4">
                {SOCIAL.map((s) => (
                  <a key={s.label} href={s.href} rel="noopener" className="hover:text-ink-inverse">
                    {s.label}
                  </a>
                ))}
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </footer>
  );
}
