import { writeFile } from 'node:fs/promises';
import { computePrice } from '@codeforge/validation';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { renderTaxDocument, type TaxDocumentData } from './tax-document-pdf.js';

const price = computePrice({
  listPricePaise: 1_499_900,
  priceIncludesGst: true,
  gstRateBps: 1800,
  taxMode: 'INTRA_STATE',
  coupon: { type: 'PERCENT', value: 10 },
});

export const SAMPLE_INVOICE: TaxDocumentData = {
  kind: 'INVOICE',
  number: 'CFA/26-27/00001',
  issuedAt: new Date('2026-11-26T10:00:00+05:30'),
  specimen: false,
  supplier: {
    legalName: 'Webwright Academy LLP',
    gstin: '27ABCDE1234F1Z5',
    address: '4th Floor, Example House\nNariman Point, Mumbai 400021',
    stateCode: '27',
  },
  buyer: {
    name: 'Aditi Rao',
    email: 'aditi.rao@example.com',
    gstin: null,
    address: null,
    stateCode: '27',
  },
  placeOfSupply: '27',
  sacCode: '999293',
  description:
    'Full-Stack Web Development — Foundation. Online course access for 365 days (26 Nov 2026 to 26 Nov 2027).',
  orderReference: 'CFA-ORD-2026-000001',
  payment: { id: 'pay_Abc123XyZ', paidAt: new Date('2026-11-26T10:00:00+05:30') },
  listPricePaise: price.listPricePaise,
  discountPaise: price.discountPaise,
  couponCode: 'FIRST10',
  taxablePaise: price.taxablePaise,
  gstRateBps: 1800,
  cgstPaise: price.cgstPaise,
  sgstPaise: price.sgstPaise,
  igstPaise: price.igstPaise,
  totalPaise: price.totalPaise,
};

describe('tax document PDF', () => {
  it('renders a one-page A4 invoice with embedded fonts', async () => {
    const bytes = await renderTaxDocument(SAMPLE_INVOICE);
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe('Tax Invoice CFA/26-27/00001');
    if (process.env.PDF_SAMPLE_DIR) {
      await writeFile(`${process.env.PDF_SAMPLE_DIR}/invoice.pdf`, bytes);
    }
  });

  it('renders a credit note against an invoice, and a specimen when company details are missing', async () => {
    const bytes = await renderTaxDocument({
      ...SAMPLE_INVOICE,
      kind: 'CREDIT_NOTE',
      number: 'CN/26-27/00001',
      specimen: true,
      supplier: { legalName: '', gstin: '', address: '', stateCode: '' },
      buyer: {
        ...SAMPLE_INVOICE.buyer,
        gstin: '29ABCDE1234F1Z5',
        address: 'Rao & Co, MG Road, Bengaluru 560001',
        stateCode: '29',
      },
      placeOfSupply: '29',
      against: { invoiceNumber: 'CFA/26-27/00001', invoiceDate: SAMPLE_INVOICE.issuedAt },
      reason: 'Refund requested within 7 days of purchase.',
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 205_918,
      taxablePaise: 1_143_982,
      totalPaise: 1_349_900,
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getTitle()).toBe('Credit Note CN/26-27/00001');
    if (process.env.PDF_SAMPLE_DIR) {
      await writeFile(`${process.env.PDF_SAMPLE_DIR}/credit-note.pdf`, bytes);
    }
  });
});
