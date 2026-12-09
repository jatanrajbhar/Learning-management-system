import { Badge, EmptyState, Panel, type BadgeTone } from '@codeforge/ui';
import type { Metadata } from 'next';
import { shortDate } from '@/lib/billing';
import { serverJson } from '@/lib/server-api';
import { CopyLink } from './copy-link';

export const metadata: Metadata = { title: 'Referrals' };

interface Referrals {
  code: string;
  link: string;
  counts: { registered: number; subscribed: number };
  referrals: { name: string; status: string; joinedAt: string; subscribedAt: string | null }[];
  rewards: {
    id: string;
    rule: string;
    type: string;
    status: string;
    details: { couponCode?: string; extendedTo?: string } | null;
    issuedAt: string | null;
  }[];
}

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  REGISTERED: { label: 'Registered', tone: 'neutral' },
  SUBSCRIBED: { label: 'Subscribed', tone: 'success' },
  VOID: { label: 'Refunded', tone: 'neutral' },
};

const REWARD_STATUS: Record<string, string> = {
  PENDING: 'Pending',
  ISSUED: 'Given',
  CANCELLED: 'Cancelled',
};

/** Referral code, link and status of each referral (SPEC §2.11). */
export default async function ReferralsPage() {
  const data = await serverJson<Referrals>('/learn/referrals');
  if (!data) return null;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex max-w-reading flex-col gap-3">
        <p className="eyebrow">Referrals</p>
        <h1 className="text-2xl md:text-3xl">Refer a colleague</h1>
        <p className="text-ink-muted">
          A colleague who registers with your code is linked to you. The referral counts as
          subscribed when they pay for a course. Any reward for referrals is announced separately
          and shown below once given.
        </p>
      </div>

      <Panel title="Your code">
        <div className="flex flex-col gap-5">
          <dl className="grid max-w-2xl gap-x-10 gap-y-5 sm:grid-cols-[auto_1fr]">
            <dt className="text-sm text-ink-muted">Referral code</dt>
            <dd className="figures text-2xl font-medium tracking-wider">{data.code}</dd>
            <dt className="text-sm text-ink-muted">Registration link</dt>
            <dd className="min-w-0">
              <CopyLink link={data.link} />
            </dd>
          </dl>
        </div>
      </Panel>

      <Panel title="Your referrals">
        <div className="flex flex-col gap-5">
          <dl className="flex gap-10">
            <div>
              <dt className="text-xs text-ink-subtle uppercase">Registered</dt>
              <dd className="figures text-2xl">{data.counts.registered}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-subtle uppercase">Subscribed</dt>
              <dd className="figures text-2xl">{data.counts.subscribed}</dd>
            </div>
          </dl>
          {data.referrals.length ? (
            <div
              className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-focus"
              // Keyboard users can scroll the table sideways on small screens.
              tabIndex={0}
              role="region"
              aria-label="Your referrals table"
            >
              <table className="w-full max-w-2xl min-w-[26rem] text-sm">
                <caption className="sr-only">Students who registered with your code</caption>
                <thead>
                  <tr className="border-b border-rule text-left text-xs text-ink-subtle uppercase">
                    <th scope="col" className="py-2 font-medium">
                      Student
                    </th>
                    <th scope="col" className="py-2 font-medium">
                      Registered
                    </th>
                    <th scope="col" className="py-2 text-right font-medium">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.referrals.map((r, i) => {
                    const s = STATUS[r.status] ?? { label: r.status, tone: 'neutral' as const };
                    return (
                      <tr key={i} className="border-b border-rule">
                        <td className="py-2.5">{r.name}</td>
                        <td className="py-2.5 whitespace-nowrap text-ink-muted">
                          {shortDate(r.joinedAt)}
                        </td>
                        <td className="py-2.5 text-right">
                          <Badge tone={s.tone}>{s.label}</Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              title="No referrals yet"
              description="Colleagues who register with your code or link appear here."
            />
          )}
        </div>
      </Panel>

      {data.rewards.length ? (
        <Panel title="Rewards">
          <div className="flex flex-col gap-5">
            <ul className="flex max-w-2xl flex-col border-t border-rule">
              {data.rewards.map((w) => (
                <li
                  key={w.id}
                  className="flex flex-wrap items-baseline justify-between gap-3 border-b border-rule py-3 text-sm"
                >
                  <span>
                    {w.rule}
                    {w.details?.couponCode ? (
                      <span className="ml-2 text-ink-muted">
                        Coupon{' '}
                        <span className="figures font-medium text-ink">{w.details.couponCode}</span>
                      </span>
                    ) : null}
                    {w.details?.extendedTo ? (
                      <span className="ml-2 text-ink-muted">
                        Access extended to {shortDate(w.details.extendedTo)}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-ink-muted">
                    {REWARD_STATUS[w.status] ?? w.status}
                    {w.issuedAt ? ` · ${shortDate(w.issuedAt)}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
