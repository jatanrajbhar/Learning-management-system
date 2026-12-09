/**
 * Invoice and credit-note rules (SPEC §2.13): financial year, document numbering, place of
 * supply, credit-note tax split and the amount in words. Pure functions, integer paise.
 *
 * To be reviewed by the firm's GST professional.
 */
import type { TaxMode } from './pricing.js';

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/** Indian financial year (1 April – 31 March, IST) of a moment, e.g. "2026-27". */
export function financialYear(at: Date): string {
  const ist = new Date(at.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const start = ist.getUTCMonth() >= 3 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** Calendar year in IST, for order references. */
export function istYear(at: Date): number {
  return new Date(at.getTime() + IST_OFFSET_MS).getUTCFullYear();
}

export type DocumentSeries = 'INVOICE' | 'CREDIT_NOTE';

const PREFIX: Record<DocumentSeries, string> = { INVOICE: 'CFA', CREDIT_NOTE: 'CN' };

/**
 * Consecutive document number within a financial year: "CFA/26-27/00001", "CN/26-27/00001".
 * GST invoice numbers may be at most 16 characters of letters, digits, "-" and "/" (Rule 46(b)).
 */
export function documentNumber(series: DocumentSeries, fy: string, sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1) throw new Error('Sequence must be 1 or more.');
  if (!/^\d{4}-\d{2}$/.test(fy)) throw new Error('Financial year must look like 2026-27.');
  const number = `${PREFIX[series]}/${fy.slice(2)}/${String(sequence).padStart(5, '0')}`;
  if (number.length > 16)
    throw new Error(`Document number ${number} is longer than 16 characters.`);
  return number;
}

/** Order reference shown to students: "CFA-ORD-2026-000123". Not a tax document. */
export function orderReference(year: number, sequence: number): string {
  return `CFA-ORD-${year}-${String(sequence).padStart(6, '0')}`;
}

/**
 * Place of supply for an online course: the buyer's registered state when a GSTIN is given
 * (its first two digits), otherwise the state the buyer gives at checkout.
 */
export function placeOfSupply(buyerStateCode: string, buyerGstin?: string | null): string {
  return buyerGstin ? buyerGstin.slice(0, 2) : buyerStateCode;
}

export interface TaxAmounts {
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
}

function round(value: number): number {
  return Math.floor(value + 0.5 + 1e-9);
}

/**
 * Splits a refund (GST-inclusive) into taxable value and tax for a credit note against an
 * invoice. `remaining` is what the invoice still carries after earlier credit notes. A refund of
 * the whole remaining amount reverses it exactly, so credit notes never add up to more or less
 * than the invoice.
 */
export function creditNoteAmounts(
  remaining: TaxAmounts,
  refundPaise: number,
  gstRateBps: number,
  taxMode: TaxMode,
): TaxAmounts {
  if (!Number.isInteger(refundPaise) || refundPaise <= 0) {
    throw new Error('Refund must be a positive whole number of paise.');
  }
  if (refundPaise > remaining.totalPaise) {
    throw new Error('Refund is more than the amount still on the invoice.');
  }
  if (refundPaise === remaining.totalPaise) return { ...remaining };

  const taxable = round((refundPaise * 10_000) / (10_000 + gstRateBps));
  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;
  if (taxMode === 'INTRA_STATE') {
    cgstPaise = Math.min(round((taxable * gstRateBps) / 2 / 10_000), remaining.cgstPaise);
    sgstPaise = Math.min(cgstPaise, remaining.sgstPaise);
  } else {
    igstPaise = Math.min(round((taxable * gstRateBps) / 10_000), remaining.igstPaise);
  }
  // The taxable value absorbs rounding so the parts add up to exactly the refund.
  const taxablePaise = refundPaise - cgstPaise - sgstPaise - igstPaise;
  return { taxablePaise, cgstPaise, sgstPaise, igstPaise, totalPaise: refundPaise };
}

/** What an invoice still carries after its credit notes. */
export function remainingOnInvoice(
  invoice: TaxAmounts,
  credited: readonly TaxAmounts[],
): TaxAmounts {
  const sum = (k: keyof TaxAmounts) => credited.reduce((s, c) => s + c[k], 0);
  return {
    taxablePaise: invoice.taxablePaise - sum('taxablePaise'),
    cgstPaise: invoice.cgstPaise - sum('cgstPaise'),
    sgstPaise: invoice.sgstPaise - sum('sgstPaise'),
    igstPaise: invoice.igstPaise - sum('igstPaise'),
    totalPaise: invoice.totalPaise - sum('totalPaise'),
  };
}

// ---------------------------------------------------------------------------
// Amount in words (Indian numbering: thousand, lakh, crore)
// ---------------------------------------------------------------------------

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function belowHundred(n: number): string {
  if (n < 20) return ONES[n]!;
  const tens = TENS[Math.floor(n / 10)]!;
  return n % 10 ? `${tens}-${ONES[n % 10]}` : tens;
}

function belowThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  return [hundreds ? `${ONES[hundreds]} Hundred` : '', rest ? belowHundred(rest) : '']
    .filter(Boolean)
    .join(' ');
}

function integerInWords(n: number): string {
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  const lakh = Math.floor((n % 10_000_000) / 100_000);
  const thousand = Math.floor((n % 100_000) / 1000);
  const rest = n % 1000;
  if (crore) parts.push(`${integerInWords(crore)} Crore`);
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
  if (rest) parts.push(belowThousand(rest));
  return parts.join(' ');
}

/** "Rupees Fourteen Thousand Nine Hundred Ninety-Nine and Fifty Paise Only". */
export function amountInWords(paise: number): string {
  if (!Number.isInteger(paise) || paise < 0) throw new Error('Amount must be whole paise.');
  const rupees = Math.floor(paise / 100);
  const p = paise % 100;
  return `Rupees ${integerInWords(rupees)}${p ? ` and ${belowHundred(p)} Paise` : ''} Only`;
}
