import fontkit from '@pdf-lib/fontkit';
import { amountInWords, formatInr, gstStateName } from '@codeforge/validation';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { fontBytes } from '../common/fonts.js';

/** Everything printed on a tax invoice or credit note. Amounts in paise. */
export interface TaxDocumentData {
  kind: 'INVOICE' | 'CREDIT_NOTE';
  number: string;
  issuedAt: Date;
  /** Supplier details not yet saved in ADMIN: the document is marked as a specimen. */
  specimen: boolean;
  supplier: { legalName: string; gstin: string; address: string; stateCode: string };
  buyer: {
    name: string;
    email: string;
    gstin: string | null;
    address: string | null;
    stateCode: string;
  };
  placeOfSupply: string;
  sacCode: string;
  description: string;
  orderReference: string;
  payment: { id: string; paidAt: Date } | null;
  listPricePaise: number;
  discountPaise: number;
  couponCode: string | null;
  taxablePaise: number;
  gstRateBps: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
  /** Credit notes only. */
  against?: { invoiceNumber: string; invoiceDate: Date };
  reason?: string;
}

const INK = rgb(0x1b / 255, 0x1f / 255, 0x24 / 255);
const MUTED = rgb(0x5a / 255, 0x60 / 255, 0x68 / 255);
const NAVY = rgb(0x1f / 255, 0x3a / 255, 0x5f / 255);
const RULE = rgb(0xe3 / 255, 0xde / 255, 0xd3 / 255);
const WARN = rgb(0x9a / 255, 0x5b / 255, 0x13 / 255);

const PAGE = { width: 595.28, height: 841.89 };
const MARGIN = 48;
const RIGHT = PAGE.width - MARGIN;

function loadFonts() {
  return Promise.all([
    fontBytes('IBMPlexSans-Regular'),
    fontBytes('IBMPlexSans-SemiBold'),
    fontBytes('IBMPlexMono-Regular'),
  ]);
}

const dateFmt = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });
const money = (paise: number) => formatInr(paise, { showPaise: true });
const pct = (bps: number) => `${(bps / 100).toFixed(bps % 100 ? 2 : 0)}%`;
const stateLabel = (code: string) => (code ? `${gstStateName(code) ?? 'Unknown'} (${code})` : '—');

interface Fonts {
  sans: PDFFont;
  bold: PDFFont;
  mono: PDFFont;
}

/** Wraps text to a width, honouring explicit line breaks. */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && line) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

class Writer {
  y = PAGE.height - MARGIN;
  constructor(
    readonly page: PDFPage,
    readonly f: Fonts,
  ) {}

  text(
    s: string,
    x: number,
    opts: { font?: PDFFont; size?: number; color?: typeof INK; y?: number } = {},
  ) {
    this.page.drawText(s, {
      x,
      y: opts.y ?? this.y,
      font: opts.font ?? this.f.sans,
      size: opts.size ?? 9.5,
      color: opts.color ?? INK,
    });
  }

  right(
    s: string,
    xRight: number,
    opts: { font?: PDFFont; size?: number; color?: typeof INK; y?: number } = {},
  ) {
    const font = opts.font ?? this.f.sans;
    const size = opts.size ?? 9.5;
    this.text(s, xRight - font.widthOfTextAtSize(s, size), { ...opts, font, size });
  }

  rule(y = this.y, from = MARGIN, to = RIGHT, thickness = 0.75, color = RULE) {
    this.page.drawLine({ start: { x: from, y }, end: { x: to, y }, thickness, color });
  }

  label(s: string, x: number, y = this.y) {
    this.text(s.toUpperCase(), x, { size: 7, color: MUTED, font: this.f.bold, y });
  }

  /** A block of wrapped lines; returns the height used. */
  block(
    lines: string[],
    x: number,
    y: number,
    opts: { font?: PDFFont; size?: number; color?: typeof INK } = {},
  ) {
    const size = opts.size ?? 9.5;
    lines.forEach((line, i) => this.text(line, x, { ...opts, size, y: y - i * size * 1.45 }));
    return lines.length * size * 1.45;
  }
}

export async function renderTaxDocument(d: TaxDocumentData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const [regular, semibold, monoBytes] = await loadFonts();
  const f: Fonts = {
    sans: await pdf.embedFont(regular, { subset: true }),
    bold: await pdf.embedFont(semibold, { subset: true }),
    mono: await pdf.embedFont(monoBytes, { subset: true }),
  };
  const title = d.kind === 'INVOICE' ? 'Tax Invoice' : 'Credit Note';
  pdf.setTitle(`${title} ${d.number}`);
  pdf.setAuthor(d.supplier.legalName || 'Webwright Academy');
  pdf.setCreator('Webwright Academy');
  pdf.setCreationDate(d.issuedAt);

  const page = pdf.addPage([PAGE.width, PAGE.height]);
  const w = new Writer(page, f);
  const half = MARGIN + (RIGHT - MARGIN) / 2 + 12;

  // ---- Masthead ------------------------------------------------------------
  w.text('Webwright Academy', MARGIN, { font: f.bold, size: 15, color: NAVY });
  w.right(title, RIGHT, { font: f.bold, size: 15 });
  w.y -= 14;
  w.text('Full-stack web development, taught by working engineers', MARGIN, { size: 8.5, color: MUTED });
  w.right(
    d.kind === 'INVOICE' ? 'Original for recipient' : 'Issued under section 34, CGST Act',
    RIGHT,
    {
      size: 8.5,
      color: MUTED,
    },
  );
  w.y -= 14;
  w.rule(w.y, MARGIN, RIGHT, 1.25, NAVY);

  if (d.specimen) {
    w.y -= 18;
    w.text(
      'SPECIMEN — company details are not yet set in ADMIN Settings. Not valid as a tax document.',
      MARGIN,
      { font: f.bold, size: 8.5, color: WARN },
    );
  }

  // ---- Supplier | document details -----------------------------------------
  w.y -= 26;
  const top = w.y;
  w.label('Supplier', MARGIN, top);
  let used = w.block([d.supplier.legalName || 'Legal name to be added'], MARGIN, top - 14, {
    font: f.bold,
  });
  used += w.block(
    wrap(d.supplier.address || 'Registered address to be added', f.sans, 9.5, half - MARGIN - 24),
    MARGIN,
    top - 14 - used,
  );
  used += w.block(
    [
      `GSTIN  ${d.supplier.gstin || 'not registered'}`,
      `State  ${stateLabel(d.supplier.stateCode)}`,
    ],
    MARGIN,
    top - 14 - used,
    { color: MUTED },
  );
  const leftBottom = top - 14 - used;

  const facts: [string, string][] = [
    [d.kind === 'INVOICE' ? 'Invoice number' : 'Credit note number', d.number],
    ['Date', dateFmt.format(d.issuedAt)],
  ];
  if (d.against) {
    facts.push(['Against invoice', d.against.invoiceNumber]);
    facts.push(['Invoice date', dateFmt.format(d.against.invoiceDate)]);
  }
  facts.push(
    ['Order', d.orderReference],
    ['Place of supply', stateLabel(d.placeOfSupply)],
    ['Reverse charge', 'No'],
  );
  facts.forEach(([k, v], i) => {
    const y = top - i * 15;
    w.text(k, half, { y, size: 8.5, color: MUTED });
    w.right(v, RIGHT, { y, size: 9, font: /number$|^Against|^Order/.test(k) ? f.mono : f.sans });
  });
  const rightBottom = top - facts.length * 15;
  w.y = Math.min(leftBottom, rightBottom) - 16;
  w.rule();

  // ---- Buyer ----------------------------------------------------------------
  w.y -= 20;
  w.label(d.kind === 'INVOICE' ? 'Billed to' : 'Recipient', MARGIN);
  const buyerLines = [d.buyer.name, d.buyer.email];
  if (d.buyer.address) buyerLines.push(...wrap(d.buyer.address, f.sans, 9.5, RIGHT - MARGIN - 200));
  w.block([buyerLines[0]!], MARGIN, w.y - 14, { font: f.bold });
  const bUsed = 14 + w.block(buyerLines.slice(1), MARGIN, w.y - 14 - 13.8);
  w.text('GSTIN', half, { y: w.y - 14, size: 8.5, color: MUTED });
  w.right(d.buyer.gstin ?? 'Unregistered (consumer)', RIGHT, {
    y: w.y - 14,
    size: 9,
    font: d.buyer.gstin ? f.mono : f.sans,
  });
  w.text('State', half, { y: w.y - 29, size: 8.5, color: MUTED });
  w.right(stateLabel(d.buyer.stateCode), RIGHT, { y: w.y - 29, size: 9 });
  w.y -= Math.max(bUsed + 14, 44) + 10;
  w.rule();

  // ---- Line items -----------------------------------------------------------
  w.y -= 22;
  const colSac = RIGHT - 170;
  w.label('Description', MARGIN);
  w.label('SAC', colSac);
  w.label('Amount', RIGHT - f.bold.widthOfTextAtSize('AMOUNT', 7));
  w.y -= 8;
  w.rule(w.y, MARGIN, RIGHT, 0.75, INK);

  w.y -= 18;
  const descLines = wrap(d.description, f.sans, 9.5, colSac - MARGIN - 20);
  w.block(descLines, MARGIN, w.y);
  w.text(d.sacCode, colSac, { font: f.mono, size: 9 });
  const isCredit = d.kind === 'CREDIT_NOTE';
  // The line shows the value of the supply excluding GST; the discount is shown separately.
  const lineValue = isCredit ? d.taxablePaise : d.taxablePaise + d.discountPaise;
  w.right(money(lineValue), RIGHT, { font: f.mono, size: 9.5 });
  w.y -= descLines.length * 13.8 + 6;

  const rows: [string, number, boolean?][] = [];
  if (!isCredit && d.discountPaise > 0) {
    rows.push([`Less: coupon${d.couponCode ? ` ${d.couponCode}` : ''}`, -d.discountPaise]);
  }
  rows.push(['Taxable value', d.taxablePaise, true]);
  const halfRate = pct(d.gstRateBps / 2);
  if (d.igstPaise > 0 || (d.cgstPaise === 0 && d.sgstPaise === 0)) {
    rows.push([`IGST @ ${pct(d.gstRateBps)}`, d.igstPaise]);
  } else {
    rows.push([`CGST @ ${halfRate}`, d.cgstPaise], [`SGST @ ${halfRate}`, d.sgstPaise]);
  }

  for (const [label, amount, strong] of rows) {
    w.rule(w.y + 10, colSac, RIGHT);
    w.text(label, colSac, {
      y: w.y - 4,
      size: 9,
      font: strong ? f.bold : f.sans,
      color: strong ? INK : MUTED,
    });
    w.right(amount < 0 ? `– ${money(-amount)}` : money(amount), RIGHT, {
      y: w.y - 4,
      font: f.mono,
      size: 9.5,
    });
    w.y -= 19;
  }
  w.rule(w.y + 10, colSac, RIGHT, 1.25, NAVY);
  w.text(isCredit ? 'Total credited' : 'Total', colSac, { y: w.y - 6, font: f.bold, size: 11 });
  w.right(money(d.totalPaise), RIGHT, { y: w.y - 6, font: f.bold, size: 11 });
  w.y -= 30;
  w.text(amountInWords(d.totalPaise), MARGIN, { size: 9, color: MUTED });

  // ---- Notes ----------------------------------------------------------------
  w.y -= 30;
  w.rule();
  w.y -= 18;
  w.label('Notes', MARGIN);
  const notes: string[] = [];
  if (d.reason) notes.push(`Reason: ${d.reason}`);
  if (d.payment) {
    notes.push(
      `${isCredit ? 'Original payment' : 'Paid online'} on ${dateFmt.format(d.payment.paidAt)}, Razorpay payment ${d.payment.id}.`,
    );
  }
  notes.push(
    'Online information and educational services delivered electronically. No physical goods are supplied.',
    'This is a computer-generated document and does not need a signature.',
  );
  w.y -= 14;
  for (const note of notes) {
    const lines = wrap(note, f.sans, 8.5, RIGHT - MARGIN);
    w.y -= w.block(lines, MARGIN, w.y, { size: 8.5, color: MUTED }) - 2;
  }

  // ---- Footer ---------------------------------------------------------------
  w.rule(MARGIN + 18);
  page.drawText(`${title} ${d.number}`, {
    x: MARGIN,
    y: MARGIN,
    size: 7.5,
    font: f.mono,
    color: MUTED,
  });
  const site = 'webwrightacademy.com';
  page.drawText(site, {
    x: RIGHT - f.sans.widthOfTextAtSize(site, 7.5),
    y: MARGIN,
    size: 7.5,
    font: f.sans,
    color: MUTED,
  });

  return pdf.save();
}
