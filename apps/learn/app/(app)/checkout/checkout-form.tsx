'use client';

import { Alert, Button, Checkbox, Field, Input, Select, Textarea } from '@codeforge/ui';
import { api, ApiRequestError } from '@codeforge/ui/api';
import { formatInr, GST_STATES, gstStateName, isValidGstin } from '@codeforge/validation';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { VerifyEmailBanner } from '../dashboard/verify-email-banner';
import { longDate, type OrderView, type Quote } from '@/lib/billing';
import { siteLinks } from '@/lib/links';

interface RazorpayResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
}
interface RazorpayInstance {
  open(): void;
  on(event: 'payment.failed', cb: (r: { error: { description?: string } }) => void): void;
}
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

/** Razorpay Checkout is loaded only when the student presses Pay. */
function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Razorpay could not be loaded.'));
    document.body.appendChild(script);
  });
}

const STATE_OPTIONS = [...GST_STATES]
  .sort((a, b) => a.name.localeCompare(b.name))
  .map((s) => ({ value: s.code, label: s.name }));

const money = (paise: number) => formatInr(paise, { showPaise: true });
const pct = (bps: number) => `${bps % 100 ? (bps / 100).toFixed(1) : bps / 100}%`;
const message = (error: unknown) =>
  error instanceof ApiRequestError ? error.body.message : 'Something went wrong. Please try again.';

export function CheckoutForm({
  initialQuote,
  initialCoupon,
  couponNotice,
  student,
}: {
  initialQuote: Quote;
  initialCoupon: string;
  couponNotice: string | null;
  student: { email: string; stateCode: string };
}) {
  const router = useRouter();
  const [quote, setQuote] = useState(initialQuote);
  const [stateCode, setStateCode] = useState(student.stateCode);
  const [business, setBusiness] = useState(false);
  const [gstin, setGstin] = useState('');
  const [legalName, setLegalName] = useState('');
  const [address, setAddress] = useState('');
  const [couponInput, setCouponInput] = useState(initialCoupon);
  const [coupon, setCoupon] = useState(initialCoupon);
  const [couponError, setCouponError] = useState<string | null>(couponNotice);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState<'quote' | 'pay' | 'simulate' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [order, setOrder] = useState<OrderView | null>(null);

  const billing = (overrides: { stateCode?: string; business?: boolean; gstin?: string } = {}) => {
    const isBusiness = overrides.business ?? business;
    const g = (overrides.gstin ?? gstin).trim().toUpperCase();
    return isBusiness && g
      ? { stateCode: overrides.stateCode ?? stateCode, gstin: g, legalName, address }
      : { stateCode: overrides.stateCode ?? stateCode };
  };

  async function refresh(next: { couponCode?: string; billing?: ReturnType<typeof billing> } = {}) {
    setBusy('quote');
    setOrder(null);
    try {
      const q = await api<Quote>('/checkout/quote', {
        body: {
          courseSlug: quote.course.slug,
          couponCode: next.couponCode ?? coupon,
          billing: next.billing ?? billing(),
        },
      });
      setQuote(q);
      return q;
    } catch (e) {
      setError(message(e));
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function applyCoupon() {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    setCouponError(null);
    const q = await refresh({ couponCode: code });
    if (!q) return;
    if (q.coupon?.valid) setCoupon(q.coupon.code);
    else {
      setCoupon('');
      setCouponError(
        q.coupon && !q.coupon.valid ? q.coupon.message : 'This coupon code is not valid.',
      );
    }
  }

  async function removeCoupon() {
    setCoupon('');
    setCouponInput('');
    setCouponError(null);
    await refresh({ couponCode: '' });
  }

  async function pay() {
    setError(null);
    setFieldErrors({});
    setBusy('pay');
    try {
      const created = await api<OrderView>('/checkout/orders', {
        body: {
          courseSlug: quote.course.slug,
          couponCode: coupon,
          billing: billing(),
          acceptTerms: accepted,
        },
      });
      if (created.status === 'PAID' || !created.payment) {
        router.push(`/checkout/orders/${created.id}`);
        return;
      }
      if (created.payment.provider === 'fake') {
        setOrder(created);
        setBusy(null);
        return;
      }
      await loadRazorpay();
      const p = created.payment;
      const rzp = new window.Razorpay!({
        key: p.keyId,
        order_id: p.razorpayOrderId,
        amount: p.amountPaise,
        currency: p.currency,
        name: p.name,
        description: p.description,
        prefill: p.prefill,
        notes: { reference: created.reference },
        theme: { color: '#7A2131' },
        // Razorpay's browser callback is not proof of payment; the order page waits for the webhook.
        handler: (_: RazorpayResponse) => router.push(`/checkout/orders/${created.id}`),
        modal: { ondismiss: () => setBusy(null) },
      });
      rzp.on('payment.failed', (r) =>
        setError(r.error.description ?? 'The payment did not go through.'),
      );
      rzp.open();
    } catch (e) {
      if (e instanceof ApiRequestError) {
        setFieldErrors(e.body.fieldErrors ?? {});
        if (e.body.fieldErrors?.couponCode) setCouponError(e.body.fieldErrors.couponCode);
      }
      setError(message(e));
      setBusy(null);
    }
  }

  async function simulate(outcome: 'success' | 'failure') {
    if (!order) return;
    setBusy('simulate');
    setError(null);
    try {
      const result = await api<OrderView>(`/checkout/orders/${order.id}/simulate`, {
        body: { outcome },
      });
      if (result.status === 'PAID') router.push(`/checkout/orders/${order.id}`);
      else {
        setError(result.lastFailure?.message ?? 'The payment did not go through.');
        setBusy(null);
      }
    } catch (e) {
      setError(message(e));
      setBusy(null);
    }
  }

  const p = quote.price;
  const free = p.totalPaise === 0;
  const intra = p.cgstPaise > 0 || (p.taxMode === 'INTRA_STATE' && p.gstPaise === 0);
  const blocked = !quote.emailVerified || !quote.canPurchase || !quote.checkoutOpen;
  const renewal = quote.currentAccessUntil && quote.canPurchase;

  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-16">
      <div className="flex min-w-0 flex-col gap-10">
        <div className="flex flex-col gap-3">
          <p className="eyebrow">Checkout</p>
          <h1 className="text-2xl md:text-3xl">{quote.course.title}</h1>
          <p className="max-w-reading text-ink-muted">
            {renewal
              ? `Renewal: ${quote.course.validityDays} more days, starting when your current access ends on ${longDate(quote.currentAccessUntil!)}.`
              : `Access for ${quote.course.validityDays} days from the day of payment: recorded lectures, study PDFs, tests and live classes.`}
          </p>
        </div>

        {!quote.emailVerified ? <VerifyEmailBanner email={student.email} /> : null}
        {!quote.canPurchase && quote.currentAccessUntil ? (
          <Alert tone="info" title="You already have access to this course">
            Your access runs until {longDate(quote.currentAccessUntil)}. Renewal opens 30 days
            before that date.
          </Alert>
        ) : null}
        {!quote.checkoutOpen ? (
          <Alert tone="warning" title="Payments are not open yet">
            Please try again later, or write to us from the Contact page.
          </Alert>
        ) : null}

        <section
          className="flex flex-col gap-5 rounded-md border border-rule bg-surface p-5 md:p-6"
          aria-labelledby="billing-heading"
        >
          <h2
            id="billing-heading"
            className="flex items-center gap-2.5 font-sans text-base font-semibold"
          >
            <span className="figures flex size-6 items-center justify-center rounded-full bg-primary-tint text-xs text-primary">
              1
            </span>
            Billing details
          </h2>
          <Field
            label="State or union territory"
            hint="Decides whether CGST and SGST or IGST is charged."
          >
            <Select
              value={stateCode}
              onValueChange={(v) => {
                setStateCode(v);
                void refresh({ billing: billing({ stateCode: v }) });
              }}
              options={STATE_OPTIONS}
              className="max-w-sm"
            />
          </Field>
          <Checkbox
            label="I need a GST invoice in my firm's name"
            description="Add your GSTIN to claim input tax credit. The place of supply is then the state of your GSTIN."
            checked={business}
            onCheckedChange={(v) => {
              const on = v === true;
              setBusiness(on);
              if (!on && gstin) void refresh({ billing: billing({ business: false }) });
            }}
          />
          {business ? (
            <div className="grid max-w-2xl gap-4 border-l border-rule pl-5 sm:grid-cols-2">
              <Field label="GSTIN" error={fieldErrors['billing.gstin']}>
                <Input
                  mono
                  maxLength={15}
                  value={gstin}
                  autoCapitalize="characters"
                  onChange={(e) => setGstin(e.target.value.toUpperCase())}
                  onBlur={() => {
                    if (isValidGstin(gstin)) void refresh();
                  }}
                />
              </Field>
              <Field label="Legal name" error={fieldErrors['billing.legalName']}>
                <Input
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  autoComplete="organization"
                />
              </Field>
              <Field
                label="Registered address"
                error={fieldErrors['billing.address']}
                className="sm:col-span-2"
              >
                <Textarea rows={3} value={address} onChange={(e) => setAddress(e.target.value)} />
              </Field>
              {gstin && !isValidGstin(gstin) && gstin.length === 15 ? (
                <p className="text-sm text-error sm:col-span-2">
                  This GSTIN does not pass the check-digit test.
                </p>
              ) : null}
            </div>
          ) : null}
        </section>

        <section
          className="flex flex-col gap-5 rounded-md border border-rule bg-surface p-5 md:p-6"
          aria-labelledby="coupon-heading"
        >
          <h2
            id="coupon-heading"
            className="flex items-center gap-2.5 font-sans text-base font-semibold"
          >
            <span className="figures flex size-6 items-center justify-center rounded-full bg-primary-tint text-xs text-primary">
              2
            </span>
            Coupon
          </h2>
          {coupon ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="figures font-medium">{coupon}</span>
              <span className="text-sm text-ink-muted">
                applied
                {quote.coupon?.valid && quote.coupon.description
                  ? ` — ${quote.coupon.description}`
                  : ''}
              </span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void removeCoupon()}
                disabled={busy !== null}
              >
                Remove
              </Button>
            </div>
          ) : (
            <form
              className="flex max-w-md items-start gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void applyCoupon();
              }}
            >
              <Field label="Coupon code" error={couponError ?? undefined} className="flex-1">
                <Input
                  mono
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  maxLength={32}
                />
              </Field>
              <Button
                type="submit"
                variant="secondary"
                className="mt-7"
                loading={busy === 'quote'}
                disabled={!couponInput.trim()}
              >
                Apply
              </Button>
            </form>
          )}
        </section>
      </div>

      <aside
        className="flex flex-col gap-5 rounded-md border border-rule bg-surface p-5 md:p-6 lg:sticky lg:top-8 lg:self-start"
        aria-label="Order summary"
      >
        <h2 className="border-b border-ink pb-3 font-sans text-base font-semibold">
          Order summary
        </h2>
        <table className="w-full text-sm">
          <caption className="sr-only">Price breakup</caption>
          <tbody className="[&_td]:py-2 [&_th]:py-2 [&_th]:text-left [&_th]:font-normal [&_th]:text-ink-muted [&_tr]:border-b [&_tr]:border-rule">
            <tr>
              <th scope="row">Course price{p.priceIncludesGst ? ' (incl. GST)' : ''}</th>
              <td className="figures text-right">{money(p.listPricePaise)}</td>
            </tr>
            <tr>
              <th scope="row">Value excluding GST</th>
              <td className="figures text-right">{money(p.baseTaxablePaise)}</td>
            </tr>
            {p.discountPaise > 0 ? (
              <tr>
                <th scope="row">Coupon {coupon}</th>
                <td className="figures text-right">– {money(p.discountPaise)}</td>
              </tr>
            ) : null}
            {p.discountPaise > 0 ? (
              <tr>
                <th scope="row">Taxable value</th>
                <td className="figures text-right">{money(p.taxablePaise)}</td>
              </tr>
            ) : null}
            {intra ? (
              <>
                <tr>
                  <th scope="row">CGST @ {pct(p.gstRateBps / 2)}</th>
                  <td className="figures text-right">{money(p.cgstPaise)}</td>
                </tr>
                <tr>
                  <th scope="row">SGST @ {pct(p.gstRateBps / 2)}</th>
                  <td className="figures text-right">{money(p.sgstPaise)}</td>
                </tr>
              </>
            ) : (
              <tr>
                <th scope="row">IGST @ {pct(p.gstRateBps)}</th>
                <td className="figures text-right">{money(p.igstPaise)}</td>
              </tr>
            )}
            <tr className="!border-b-0">
              <th scope="row" className="!font-semibold !text-ink">
                Total payable
              </th>
              <td className="figures text-right text-lg font-semibold">{money(p.totalPaise)}</td>
            </tr>
          </tbody>
        </table>
        <p className="text-xs text-ink-subtle">
          Place of supply: {gstStateName(quote.placeOfSupply)} ({quote.placeOfSupply}). A GST
          invoice is emailed to {student.email}.
        </p>

        <Checkbox
          label={
            <>
              I agree to the{' '}
              <a
                href={siteLinks.terms}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-2"
              >
                Terms of Use
              </a>{' '}
              and the{' '}
              <a
                href={siteLinks.refund}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-2"
              >
                Refund Policy
              </a>
            </>
          }
          checked={accepted}
          onCheckedChange={(v) => setAccepted(v === true)}
        />
        {error ? <Alert tone="error">{error}</Alert> : null}

        {order?.payment?.simulated ? (
          <div className="flex flex-col gap-3 border-l-2 border-accent bg-sunken p-4 text-sm">
            <p className="font-medium">Local test payment</p>
            <p className="text-ink-muted">
              Razorpay is not configured on this server. These buttons send the signed webhook
              Razorpay would send, through the same checks as a real payment. No money moves.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                loading={busy === 'simulate'}
                onClick={() => void simulate('success')}
              >
                Simulate successful payment
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy !== null}
                onClick={() => void simulate('failure')}
              >
                Simulate declined payment
              </Button>
            </div>
          </div>
        ) : (
          <Button
            size="lg"
            className="w-full"
            loading={busy === 'pay'}
            disabled={blocked || !accepted || busy !== null}
            onClick={() => void pay()}
          >
            {free ? 'Confirm free access' : `Pay ${money(p.totalPaise)}`}
          </Button>
        )}
        <p className="text-xs text-ink-subtle">
          {free
            ? 'Your coupon covers the full price. No payment details are needed.'
            : 'Payments are processed by Razorpay: UPI, cards, net banking and wallets. We never see your card details.'}
        </p>
      </aside>
    </div>
  );
}
