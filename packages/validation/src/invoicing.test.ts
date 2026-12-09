import { describe, expect, it } from 'vitest';
import {
  amountInWords,
  creditNoteAmounts,
  documentNumber,
  financialYear,
  orderReference,
  placeOfSupply,
  remainingOnInvoice,
  type TaxAmounts,
} from './invoicing.js';
import { computePrice } from './pricing.js';

describe('financial year', () => {
  it('runs from 1 April to 31 March in Indian time', () => {
    expect(financialYear(new Date('2026-04-01T00:00:00+05:30'))).toBe('2026-27');
    expect(financialYear(new Date('2027-03-31T23:59:59+05:30'))).toBe('2026-27');
    expect(financialYear(new Date('2026-03-31T23:59:59+05:30'))).toBe('2025-26');
  });

  it('uses Indian time, not UTC, at the year boundary', () => {
    // 31 March 2026, 19:00 UTC is already 1 April 2026, 00:30 in India.
    expect(financialYear(new Date('2026-03-31T19:00:00Z'))).toBe('2026-27');
    expect(financialYear(new Date('2026-03-31T18:29:59Z'))).toBe('2025-26');
  });

  it('pads the closing year across a century', () => {
    expect(financialYear(new Date('2099-06-01T00:00:00+05:30'))).toBe('2099-00');
  });
});

describe('document numbers', () => {
  it('numbers invoices and credit notes per financial year', () => {
    expect(documentNumber('INVOICE', '2026-27', 1)).toBe('CFA/26-27/00001');
    expect(documentNumber('CREDIT_NOTE', '2026-27', 42)).toBe('CN/26-27/00042');
  });

  it('stays within the 16-character limit for GST invoice numbers', () => {
    expect(documentNumber('INVOICE', '2026-27', 999_999)).toHaveLength(16);
    expect(() => documentNumber('INVOICE', '2026-27', 1_000_000)).toThrow(/16 characters/);
  });

  it('rejects bad input', () => {
    expect(() => documentNumber('INVOICE', '2026', 1)).toThrow();
    expect(() => documentNumber('INVOICE', '2026-27', 0)).toThrow();
  });

  it('formats order references', () => {
    expect(orderReference(2026, 123)).toBe('CFA-ORD-2026-000123');
  });
});

describe('place of supply', () => {
  it('is the GSTIN state for business buyers, otherwise the state given at checkout', () => {
    expect(placeOfSupply('27', null)).toBe('27');
    expect(placeOfSupply('27', '29ABCDE1234F1Z5')).toBe('29');
  });
});

describe('credit notes', () => {
  const invoice = (taxMode: 'INTRA_STATE' | 'INTER_STATE'): TaxAmounts => {
    const p = computePrice({
      listPricePaise: 1_499_900,
      priceIncludesGst: true,
      gstRateBps: 1800,
      taxMode,
    });
    return {
      taxablePaise: p.taxablePaise,
      cgstPaise: p.cgstPaise,
      sgstPaise: p.sgstPaise,
      igstPaise: p.igstPaise,
      totalPaise: p.totalPaise,
    };
  };

  it('a full refund reverses the invoice exactly', () => {
    const inv = invoice('INTRA_STATE');
    expect(creditNoteAmounts(inv, inv.totalPaise, 1800, 'INTRA_STATE')).toEqual(inv);
  });

  it('a partial refund is split into taxable value and tax that add up to the refund', () => {
    const inv = invoice('INTER_STATE');
    const cn = creditNoteAmounts(inv, 500_000, 1800, 'INTER_STATE');
    expect(cn.totalPaise).toBe(500_000);
    expect(cn.taxablePaise + cn.igstPaise).toBe(500_000);
    expect(cn.igstPaise).toBe(76_271); // 18% of ₹4,237.29
    expect(cn.cgstPaise + cn.sgstPaise).toBe(0);
  });

  it('intra-state partial refunds split CGST and SGST equally', () => {
    const inv = invoice('INTRA_STATE');
    const cn = creditNoteAmounts(inv, 100_001, 1800, 'INTRA_STATE');
    expect(cn.cgstPaise).toBe(cn.sgstPaise);
    expect(cn.taxablePaise + cn.cgstPaise + cn.sgstPaise).toBe(100_001);
  });

  it('several partial refunds never credit more than the invoice, and the last one closes it exactly', () => {
    const inv = invoice('INTRA_STATE');
    const notes: TaxAmounts[] = [];
    for (const amount of [333_333, 333_333]) {
      notes.push(creditNoteAmounts(remainingOnInvoice(inv, notes), amount, 1800, 'INTRA_STATE'));
    }
    const rest = remainingOnInvoice(inv, notes);
    notes.push(creditNoteAmounts(rest, rest.totalPaise, 1800, 'INTRA_STATE'));
    expect(remainingOnInvoice(inv, notes)).toEqual({
      taxablePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalPaise: 0,
    });
  });

  it('refuses refunds above the amount left on the invoice', () => {
    const inv = invoice('INTER_STATE');
    expect(() => creditNoteAmounts(inv, inv.totalPaise + 1, 1800, 'INTER_STATE')).toThrow();
    expect(() => creditNoteAmounts(inv, 0, 1800, 'INTER_STATE')).toThrow();
  });
});

describe('amount in words', () => {
  it('uses Indian numbering', () => {
    expect(amountInWords(1_499_900)).toBe('Rupees Fourteen Thousand Nine Hundred Ninety-Nine Only');
    expect(amountInWords(12_345_678_950)).toBe(
      'Rupees Twelve Crore Thirty-Four Lakh Fifty-Six Thousand Seven Hundred Eighty-Nine and Fifty Paise Only',
    );
    expect(amountInWords(10_000_000)).toBe('Rupees One Lakh Only');
    expect(amountInWords(5)).toBe('Rupees Zero and Five Paise Only');
  });
});
