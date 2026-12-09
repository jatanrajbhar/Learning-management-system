'use client';

import {
  Badge,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTrigger,
  EmptyState,
  Field,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { useState, type ReactNode } from 'react';
import { PageTitle } from '@/components/admin-shell';
import { useCan } from '@/components/admin-context';
import {
  ConfirmButton,
  FormError,
  LoadError,
  Loading,
  StatusBadge,
  serverFieldErrors,
} from '@/components/common';
import { fmtDay, rupees } from '@/lib/can';
import { useAction, useApi } from '@/lib/query';

const KEY = '/admin/referrals';
const RULES = '/admin/referral-rules';

interface Reward {
  id: string;
  status: string;
  recipientUserId: string;
  details: { couponCode?: string; extendedTo?: string } | null;
  rule: { name: string; rewardType: string };
}
interface Referral {
  id: string;
  codeUsed: string;
  status: string;
  flagged: boolean;
  flagReasons: string[];
  createdAt: string;
  subscribedAt: string | null;
  referrer: { id: string; fullName: string; email: string };
  referee: { id: string; fullName: string; email: string };
  rewards: Reward[];
}
interface ListResponse {
  referrals: Referral[];
  total: number;
  pageSize: number;
  summary: { total: number; subscribed: number; void: number; flagged: number; conversion: number };
}
interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  rewardType: 'DISCOUNT_COUPON' | 'CASHBACK_CREDIT' | 'ACCESS_EXTENSION';
  recipient: 'REFERRER' | 'REFEREE' | 'BOTH';
  config: { percentOff?: number; validDays?: number; amountPaise?: number; extensionDays?: number };
  validFrom: string | null;
  validUntil: string | null;
  _count: { rewards: number };
}

const FLAG_LABELS: Record<string, string> = {
  same_mobile_as_referrer: 'Same mobile as referrer',
  same_device_as_referrer: 'Same device as referrer',
};
const TYPE_LABELS: Record<Rule['rewardType'], string> = {
  ACCESS_EXTENSION: 'Access extension',
  DISCOUNT_COUPON: 'Discount coupon',
  CASHBACK_CREDIT: 'Cashback',
};
const RECIPIENT_LABELS: Record<Rule['recipient'], string> = {
  REFERRER: 'Referrer',
  REFEREE: 'New student',
  BOTH: 'Both',
};
const STATUS_OPTIONS = [
  { value: 'any', label: 'Any status' },
  { value: 'REGISTERED', label: 'Registered' },
  { value: 'SUBSCRIBED', label: 'Subscribed' },
  { value: 'VOID', label: 'Void' },
  { value: 'flagged', label: 'Flagged for review' },
];

const describeRule = (r: Rule) =>
  r.rewardType === 'ACCESS_EXTENSION'
    ? `${r.config.extensionDays} days added to the current access`
    : r.rewardType === 'DISCOUNT_COUPON'
      ? `${r.config.percentOff}% single-use coupon, valid ${r.config.validDays} days`
      : `${rupees(r.config.amountPaise ?? 0)}, paid by the accounts team`;

/** Referrals and the reward rules (SPEC §2.11, §3). */
export default function ReferralsPage() {
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('any');
  const [page, setPage] = useState(1);
  const canWrite = useCan('students.write');

  const params = new URLSearchParams({
    ...(search ? { q: search } : {}),
    ...(status !== 'any' ? { status } : {}),
    page: String(page),
  });
  const { data, error, isLoading } = useApi<ListResponse>(`${KEY}?${params.toString()}`);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageTitle
        eyebrow="Students"
        title="Referrals"
        actions={
          <Button asChild variant="secondary">
            <a href={`/api${KEY}/export?${params.toString()}`}>Export CSV</a>
          </Button>
        }
      >
        A referral is recorded when a student registers with another student&apos;s code, and counts
        as subscribed on their first paid order. Referrals from the same mobile number or device are
        flagged and their rewards held until reviewed.
      </PageTitle>

      <RulesSection />

      <h2 className="mt-10 mb-4 font-sans text-base font-semibold">Referrals</h2>
      {data ? (
        <dl className="mb-6 grid grid-cols-2 gap-px border border-rule bg-rule sm:grid-cols-4">
          {[
            ['Registered', String(data.summary.total)],
            ['Subscribed', String(data.summary.subscribed)],
            ['Conversion', `${data.summary.conversion}%`],
            ['Flagged', String(data.summary.flagged)],
          ].map(([k, v]) => (
            <div key={k} className="flex flex-col gap-1 bg-surface px-4 py-3">
              <dt className="text-xs text-ink-subtle">{k}</dt>
              <dd className="figures text-lg">{v}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      <form
        className="mb-6 grid gap-3 sm:grid-cols-[1fr_14rem]"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(q.trim());
          setPage(1);
        }}
      >
        <Field label="Search" hint="Referral code, or either student's email.">
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onBlur={() => setSearch(q.trim())}
          />
        </Field>
        <Field label="Status">
          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
            options={STATUS_OPTIONS}
          />
        </Field>
        <button type="submit" className="sr-only">
          Search
        </button>
      </form>

      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : !data?.referrals.length ? (
        <EmptyState
          title="No referrals match"
          description="Change the filters, or clear the search."
        />
      ) : (
        <>
          <Table label="Referrals" density="compact">
            <TableHeader>
              <TableRow>
                <TableHead>Referrer</TableHead>
                <TableHead>New student</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Rewards</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.referrals.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="text-sm">
                    {r.referrer.fullName}
                    <span className="block text-xs text-ink-subtle">{r.referrer.email}</span>
                    <span className="figures block text-xs text-ink-subtle">{r.codeUsed}</span>
                  </TableCell>
                  <TableCell className="text-sm">
                    {r.referee.fullName}
                    <span className="block text-xs text-ink-subtle">{r.referee.email}</span>
                    <span className="block text-xs text-ink-subtle">
                      Registered {fmtDay(r.createdAt)}
                    </span>
                  </TableCell>
                  <TableCell className="text-sm">
                    <span className="flex flex-col items-start gap-1">
                      <StatusBadge status={r.status} />
                      {r.subscribedAt ? (
                        <span className="text-xs text-ink-subtle">
                          Paid {fmtDay(r.subscribedAt)}
                        </span>
                      ) : null}
                      {r.flagged ? (
                        <Badge tone="warning">
                          {r.flagReasons.map((f) => FLAG_LABELS[f] ?? f).join('; ') || 'Flagged'}
                        </Badge>
                      ) : null}
                    </span>
                  </TableCell>
                  <TableCell className="text-sm">
                    {r.rewards.length ? (
                      <ul className="flex flex-col gap-1.5">
                        {r.rewards.map((w) => (
                          <RewardLine key={w.id} reward={w} referral={r} canWrite={canWrite} />
                        ))}
                      </ul>
                    ) : (
                      <span className="text-ink-subtle">—</span>
                    )}
                  </TableCell>
                  <TableCell>{canWrite ? <ReferralActions referral={r} /> : null}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {pages > 1 ? (
            <div className="mt-4 flex items-center gap-3 text-sm">
              <Button
                size="sm"
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <span className="figures text-ink-muted">
                Page {page} of {pages}
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={page >= pages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          ) : null}
        </>
      )}
    </>
  );
}

function RewardLine({
  reward,
  referral,
  canWrite,
}: {
  reward: Reward;
  referral: Referral;
  canWrite: boolean;
}) {
  const settle = useAction(
    (action: 'mark-issued' | 'cancel') =>
      api(`/admin/referral-rewards/${reward.id}/${action}`, { method: 'POST' }),
    { invalidate: [KEY], success: 'Reward updated.' },
  );
  const to = reward.recipientUserId === referral.referrer.id ? 'referrer' : 'new student';
  return (
    <li className="flex flex-col gap-1">
      <span>
        {reward.rule.name} <span className="text-ink-subtle">to {to}</span>{' '}
        <StatusBadge status={reward.status} />
      </span>
      {reward.details?.couponCode ? (
        <span className="figures text-xs text-ink-subtle">{reward.details.couponCode}</span>
      ) : null}
      {canWrite && reward.status === 'PENDING' && !referral.flagged ? (
        <span className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={() => settle.mutate('mark-issued')}>
            Mark given
          </Button>
          <Button size="sm" variant="ghost" onClick={() => settle.mutate('cancel')}>
            Cancel
          </Button>
        </span>
      ) : null}
    </li>
  );
}

function ReferralActions({ referral }: { referral: Referral }) {
  const voidIt = useAction(() => api(`${KEY}/${referral.id}/void`, { method: 'POST' }), {
    invalidate: [KEY],
    success: 'Referral voided.',
  });
  const clear = useAction(() => api(`${KEY}/${referral.id}/clear-flag`, { method: 'POST' }), {
    invalidate: [KEY],
    success: 'Flag cleared. Any held rewards have been given.',
  });
  if (referral.status === 'VOID') return null;
  return (
    <span className="flex flex-wrap justify-end gap-2">
      {referral.flagged ? (
        <ConfirmButton
          label="Clear flag"
          variant="ghost"
          confirmVariant="primary"
          title="Clear the flag on this referral?"
          description="Do this only after checking that these are two different people. Rewards held back for this referral are given at once."
          confirmLabel="Clear flag"
          onConfirm={() => clear.mutateAsync(undefined)}
        />
      ) : null}
      <ConfirmButton
        label="Void"
        variant="ghost"
        title="Void this referral?"
        description="It stops counting for the referrer, and rewards not yet given are cancelled. Rewards already given are not reversed."
        confirmLabel="Void referral"
        onConfirm={() => voidIt.mutateAsync(undefined)}
      />
    </span>
  );
}

// ---------------------------------------------------------------------------

function RulesSection() {
  const { data, error, isLoading } = useApi<{ rules: Rule[] }>(RULES);
  const canEdit = useCan('settings.write');
  const toggle = useAction(
    ({ id, enabled }: { id: string; enabled: boolean }) =>
      api(`${RULES}/${id}/enabled`, { body: { enabled } }),
    { invalidate: [RULES], success: 'Rule updated.' },
  );
  const remove = useAction((id: string) => api(`${RULES}/${id}`, { method: 'DELETE' }), {
    invalidate: [RULES],
    success: 'Rule deleted.',
  });

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="font-sans text-base font-semibold">Reward rules</h2>
          <p className="max-w-reading text-sm text-ink-muted">
            Nothing is rewarded until a rule is switched on. A rule applies to referrals that
            subscribe while it is on and within its dates.
          </p>
        </div>
        {canEdit ? (
          <RuleDialog
            trigger={
              <Button size="sm" variant="secondary">
                New rule
              </Button>
            }
          />
        ) : null}
      </div>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : !data?.rules.length ? (
        <p className="text-sm text-ink-subtle">No rules yet.</p>
      ) : (
        <Table label="Reward rules" density="compact">
          <TableHeader>
            <TableRow>
              <TableHead>Rule</TableHead>
              <TableHead>For</TableHead>
              <TableHead>Dates</TableHead>
              <TableHead numeric>Given</TableHead>
              <TableHead>State</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.rules.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="text-sm">
                  {r.name}
                  <span className="block text-xs text-ink-subtle">
                    {TYPE_LABELS[r.rewardType]}: {describeRule(r)}
                  </span>
                </TableCell>
                <TableCell className="text-sm">{RECIPIENT_LABELS[r.recipient]}</TableCell>
                <TableCell className="text-sm whitespace-nowrap">
                  {r.validFrom || r.validUntil
                    ? `${r.validFrom ? fmtDay(r.validFrom) : 'Any time'} – ${r.validUntil ? fmtDay(r.validUntil) : 'open'}`
                    : 'No limit'}
                </TableCell>
                <TableCell numeric>{r._count.rewards}</TableCell>
                <TableCell>
                  <Badge tone={r.enabled ? 'success' : 'neutral'}>{r.enabled ? 'On' : 'Off'}</Badge>
                </TableCell>
                <TableCell>
                  {canEdit ? (
                    <span className="flex flex-wrap justify-end gap-2">
                      <ConfirmButton
                        label={r.enabled ? 'Switch off' : 'Switch on'}
                        variant="ghost"
                        confirmVariant={r.enabled ? 'danger' : 'primary'}
                        title={r.enabled ? `Switch off “${r.name}”?` : `Switch on “${r.name}”?`}
                        description={
                          r.enabled
                            ? 'Referrals that subscribe from now on get nothing from this rule. Rewards already given stay.'
                            : `Every referral that subscribes from now on gives: ${describeRule(r)}, to the ${RECIPIENT_LABELS[r.recipient].toLowerCase()}.`
                        }
                        confirmLabel={r.enabled ? 'Switch off' : 'Switch on'}
                        onConfirm={() => toggle.mutateAsync({ id: r.id, enabled: !r.enabled })}
                      />
                      <RuleDialog
                        rule={r}
                        trigger={
                          <Button size="sm" variant="ghost">
                            Edit
                          </Button>
                        }
                      />
                      {r._count.rewards === 0 ? (
                        <ConfirmButton
                          label="Delete"
                          variant="ghost"
                          title={`Delete “${r.name}”?`}
                          description="The rule has not given any rewards, so it can be deleted."
                          confirmLabel="Delete"
                          onConfirm={() => remove.mutateAsync(r.id)}
                        />
                      ) : null}
                    </span>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

const toLocalDate = (iso: string | null) => (iso ? iso.slice(0, 10) : '');
/** A date input (IST calendar day) as the start of that day in India. */
const fromLocalDate = (d: string) => (d ? `${d}T00:00:00+05:30` : null);

function RuleDialog({ rule, trigger }: { rule?: Rule; trigger: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(rule?.name ?? '');
  const [rewardType, setRewardType] = useState<Rule['rewardType']>(
    rule?.rewardType ?? 'ACCESS_EXTENSION',
  );
  const [recipient, setRecipient] = useState<Rule['recipient']>(rule?.recipient ?? 'REFERRER');
  const [extensionDays, setExtensionDays] = useState(String(rule?.config.extensionDays ?? 30));
  const [percentOff, setPercentOff] = useState(String(rule?.config.percentOff ?? 10));
  const [validDays, setValidDays] = useState(String(rule?.config.validDays ?? 60));
  const [amountRupees, setAmountRupees] = useState(
    rule?.config.amountPaise ? String(rule.config.amountPaise / 100) : '500',
  );
  const [validFrom, setValidFrom] = useState(toLocalDate(rule?.validFrom ?? null));
  const [validUntil, setValidUntil] = useState(toLocalDate(rule?.validUntil ?? null));
  const [failure, setFailure] = useState<{
    message: string;
    fields: Record<string, string>;
  } | null>(null);

  const config =
    rewardType === 'ACCESS_EXTENSION'
      ? { extensionDays: Number(extensionDays) }
      : rewardType === 'DISCOUNT_COUPON'
        ? { percentOff: Number(percentOff), validDays: Number(validDays) }
        : { amountRupees };
  const save = useAction(
    () =>
      api(rule ? `${RULES}/${rule.id}` : RULES, {
        method: rule ? 'PATCH' : 'POST',
        body: {
          name,
          rewardType,
          recipient,
          config,
          validFrom: fromLocalDate(validFrom),
          validUntil: fromLocalDate(validUntil),
        },
      }),
    {
      invalidate: [RULES],
      success: rule ? 'Rule saved.' : 'Rule created. It is off until you switch it on.',
      silentError: true,
    },
  );
  const f = failure?.fields ?? {};

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        setFailure(null);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        title={rule ? 'Edit reward rule' : 'New reward rule'}
        description={rule ? undefined : 'New rules start switched off.'}
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(undefined, {
              onSuccess: () => setOpen(false),
              onError: (err) => setFailure(serverFieldErrors(err)),
            });
          }}
        >
          <FormError message={failure?.message ?? null} />
          <Field label="Name" error={f.name}>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Reward" error={f.rewardType}>
              <Select
                value={rewardType}
                onValueChange={(v) => setRewardType(v as Rule['rewardType'])}
                options={Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label }))}
              />
            </Field>
            <Field label="Given to" error={f.recipient}>
              <Select
                value={recipient}
                onValueChange={(v) => setRecipient(v as Rule['recipient'])}
                options={Object.entries(RECIPIENT_LABELS).map(([value, label]) => ({
                  value,
                  label,
                }))}
              />
            </Field>
          </div>
          {rewardType === 'ACCESS_EXTENSION' ? (
            <Field
              label="Days added"
              hint="Added to the recipient's current access to the course."
              error={f['config.extensionDays']}
            >
              <Input
                inputMode="numeric"
                mono
                value={extensionDays}
                onChange={(e) => setExtensionDays(e.target.value)}
              />
            </Field>
          ) : rewardType === 'DISCOUNT_COUPON' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Percent off" error={f['config.percentOff']}>
                <Input
                  inputMode="numeric"
                  mono
                  value={percentOff}
                  onChange={(e) => setPercentOff(e.target.value)}
                />
              </Field>
              <Field label="Valid for (days)" error={f['config.validDays']}>
                <Input
                  inputMode="numeric"
                  mono
                  value={validDays}
                  onChange={(e) => setValidDays(e.target.value)}
                />
              </Field>
            </div>
          ) : (
            <Field
              label="Amount (₹)"
              hint="There is no wallet: the accounts team pays it and marks the reward as given."
              error={f['config.amountRupees']}
            >
              <Input
                inputMode="decimal"
                mono
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
              />
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="From (optional)" error={f.validFrom}>
              <Input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
            </Field>
            <Field label="Until (optional)" error={f.validUntil}>
              <Input
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
              />
            </Field>
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost">Cancel</Button>
            </DialogClose>
            <Button type="submit" loading={save.isPending}>
              {rule ? 'Save rule' : 'Create rule'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
