'use client';

import {
  Alert,
  Button,
  Field,
  Input,
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableRow,
} from '@codeforge/ui';
import { api, ApiRequestError } from '@codeforge/ui/api';
import { formatInr, type PriceBreakup as Breakup } from '@codeforge/validation';
import { useState, type FormEvent } from 'react';
import { enrolUrl } from '@/lib/site';

type CouponResult =
  | {
      valid: true;
      code: string;
      description: string | null;
      price: Breakup;
      conditions: { firstPurchaseOnly: boolean };
    }
  | { valid: false; reason: string; message: string };

const pct = (bps: number) => `${bps / 100}%`;

/** Price breakup with a live coupon check (SPEC §1 Pricing). */
export function PriceBreakup({
  courseSlug,
  base,
  suggestedCode,
}: {
  courseSlug: string;
  base: Breakup;
  suggestedCode?: string;
}) {
  const [code, setCode] = useState('');
  const [applied, setApplied] = useState<{
    code: string;
    price: Breakup;
    note: string | null;
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const price = applied?.price ?? base;

  async function apply(event: FormEvent) {
    event.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<CouponResult>('/public/coupons/validate', {
        body: { code: trimmed, courseSlug },
      });
      if (res.valid) {
        setApplied({
          code: res.code,
          price: res.price,
          note: res.conditions.firstPurchaseOnly
            ? 'This coupon is for a first purchase only; checked at checkout.'
            : null,
        });
        setCode('');
      } else {
        setMessage(res.message);
      }
    } catch (error) {
      setMessage(
        error instanceof ApiRequestError
          ? (error.body.fieldErrors?.code ?? error.body.message)
          : 'Could not check the coupon. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Table label="Price breakup">
        <TableBody>
          <TableRow>
            <TableCell>
              Course fee before GST
              {price.priceIncludesGst ? (
                <span className="block text-xs text-ink-subtle">
                  Listed at {formatInr(price.listPricePaise)} including GST
                </span>
              ) : null}
            </TableCell>
            <TableCell numeric>{formatInr(price.baseTaxablePaise, { showPaise: true })}</TableCell>
          </TableRow>
          {applied ? (
            <TableRow>
              <TableCell>
                Coupon <span className="figures">{applied.code}</span>
                <span className="block text-xs text-ink-subtle">Reduces the taxable value</span>
              </TableCell>
              <TableCell numeric className="text-success">
                −{formatInr(price.discountPaise, { showPaise: true })}
              </TableCell>
            </TableRow>
          ) : null}
          <TableRow>
            <TableCell>Taxable value</TableCell>
            <TableCell numeric>{formatInr(price.taxablePaise, { showPaise: true })}</TableCell>
          </TableRow>
          <TableRow>
            <TableCell>
              GST @ {pct(price.gstRateBps)}
              <span className="block text-xs text-ink-subtle">
                CGST + SGST in your own state, or IGST — shown on your invoice
              </span>
            </TableCell>
            <TableCell numeric>{formatInr(price.gstPaise, { showPaise: true })}</TableCell>
          </TableRow>
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell>You pay</TableCell>
            <TableCell numeric className="text-base">
              {formatInr(price.totalPaise)}
            </TableCell>
          </TableRow>
        </TableFooter>
      </Table>

      {applied ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-success">Coupon {applied.code} applied.</span>
          {applied.note ? <span className="text-ink-subtle">{applied.note}</span> : null}
          <Button variant="link" size="sm" onClick={() => setApplied(null)}>
            Remove
          </Button>
        </div>
      ) : (
        <form onSubmit={apply} className="flex flex-col gap-2" noValidate>
          <Field
            label="Have a coupon?"
            hint={suggestedCode ? `Current offer: ${suggestedCode}` : undefined}
          >
            <div className="flex gap-2">
              <Input
                mono
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                autoCapitalize="characters"
                autoComplete="off"
                maxLength={32}
                className="max-w-56"
              />
              <Button type="submit" variant="secondary" loading={busy}>
                Apply
              </Button>
            </div>
          </Field>
          {message ? (
            <Alert tone="error" className="max-w-md">
              {message}
            </Alert>
          ) : null}
        </form>
      )}

      <Button asChild size="lg" className="self-start">
        <a href={enrolUrl(courseSlug, applied?.code)}>Enrol for {formatInr(price.totalPaise)}</a>
      </Button>
    </div>
  );
}
