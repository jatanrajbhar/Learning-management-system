import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';
import { fontBytes } from '../common/fonts.js';

export interface CertificateData {
  number: string;
  name: string;
  courseTitle: string;
  completedAt: Date;
  verifyUrl: string;
  signatory: { name: string; title: string };
  /** PNG or JPEG bytes uploaded in ADMIN, if any. */
  signature: Buffer | null;
  seal: Buffer | null;
}

const INK = rgb(0x1b / 255, 0x1f / 255, 0x24 / 255);
const MUTED = rgb(0x4b / 255, 0x53 / 255, 0x5d / 255);
const NAVY = rgb(0x1f / 255, 0x3a / 255, 0x5f / 255);
const BRASS = rgb(0xb7 / 255, 0x79 / 255, 0x1f / 255);
const PAPER = rgb(0xfb / 255, 0xfa / 255, 0xf6 / 255);

const W = 841.89;
const H = 595.28;

const dateFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

function centred(page: PDFPage, text: string, y: number, font: PDFFont, size: number, color = INK) {
  page.drawText(text, { x: (W - font.widthOfTextAtSize(text, size)) / 2, y, size, font, color });
}

/** Largest size up to `max` at which the text fits the width. */
function fit(text: string, font: PDFFont, max: number, width: number) {
  let size = max;
  while (size > 10 && font.widthOfTextAtSize(text, size) > width) size -= 1;
  return size;
}

async function embedImage(pdf: PDFDocument, bytes: Buffer | null): Promise<PDFImage | null> {
  if (!bytes) return null;
  try {
    return bytes[0] === 0x89 ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  } catch {
    return null;
  }
}

/** Certificate of completion (SPEC §2.10): landscape A4, with a QR code to the SITE verification page. */
export async function renderCertificate(d: CertificateData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const [serif, serifItalic, sans, sansBold, mono] = await Promise.all([
    fontBytes('SourceSerif4-Semibold').then((b) => pdf.embedFont(b, { subset: true })),
    fontBytes('SourceSerif4-It').then((b) => pdf.embedFont(b, { subset: true })),
    fontBytes('IBMPlexSans-Regular').then((b) => pdf.embedFont(b, { subset: true })),
    fontBytes('IBMPlexSans-SemiBold').then((b) => pdf.embedFont(b, { subset: true })),
    fontBytes('IBMPlexMono-Regular').then((b) => pdf.embedFont(b, { subset: true })),
  ]);
  pdf.setTitle(`Certificate ${d.number}`);
  pdf.setAuthor('Webwright Academy');
  pdf.setCreator('Webwright Academy');

  const page = pdf.addPage([W, H]);
  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: PAPER });
  // Hairline double frame: navy outside, brass inside.
  page.drawRectangle({
    x: 24,
    y: 24,
    width: W - 48,
    height: H - 48,
    borderColor: NAVY,
    borderWidth: 1.2,
  });
  page.drawRectangle({
    x: 31,
    y: 31,
    width: W - 62,
    height: H - 62,
    borderColor: BRASS,
    borderWidth: 0.5,
  });

  const brand = 'G S C   T A X   A C A D E M Y';
  centred(page, brand, H - 82, sansBold, 10.5, NAVY);
  centred(page, 'Certificate of Completion', H - 140, serif, 32, NAVY);
  centred(page, 'This certifies that', H - 188, sans, 11.5, MUTED);

  const nameSize = fit(d.name, serif, 36, W - 220);
  centred(page, d.name, H - 238, serif, nameSize, INK);
  const nameWidth = Math.min(
    W - 220,
    Math.max(240, serif.widthOfTextAtSize(d.name, nameSize) + 60),
  );
  page.drawLine({
    start: { x: (W - nameWidth) / 2, y: H - 252 },
    end: { x: (W + nameWidth) / 2, y: H - 252 },
    thickness: 0.6,
    color: BRASS,
  });

  centred(page, 'has completed every lecture and test of the course', H - 282, sans, 11.5, MUTED);
  centred(
    page,
    d.courseTitle,
    H - 316,
    serifItalic,
    fit(d.courseTitle, serifItalic, 21, W - 200),
    INK,
  );
  centred(page, `on ${dateFmt.format(d.completedAt)}`, H - 346, sans, 11.5, MUTED);

  // Signature (left), seal (centre), QR and number (right).
  const baseY = 92;
  const [signature, seal] = await Promise.all([
    embedImage(pdf, d.signature),
    embedImage(pdf, d.seal),
  ]);
  const leftX = 110;
  if (signature) {
    const s = signature.scaleToFit(170, 52);
    page.drawImage(signature, {
      x: leftX + (190 - s.width) / 2,
      y: baseY + 44,
      width: s.width,
      height: s.height,
    });
  }
  page.drawLine({
    start: { x: leftX, y: baseY + 38 },
    end: { x: leftX + 190, y: baseY + 38 },
    thickness: 0.6,
    color: INK,
  });
  const signName = d.signatory.name || 'Authorised signatory';
  page.drawText(signName, {
    x: leftX + (190 - sansBold.widthOfTextAtSize(signName, 10)) / 2,
    y: baseY + 22,
    size: 10,
    font: sansBold,
    color: INK,
  });
  const signTitle = d.signatory.title || 'Webwright Academy';
  page.drawText(signTitle, {
    x: leftX + (190 - sans.widthOfTextAtSize(signTitle, 9)) / 2,
    y: baseY + 8,
    size: 9,
    font: sans,
    color: MUTED,
  });

  if (seal) {
    const s = seal.scaleToFit(92, 92);
    page.drawImage(seal, { x: (W - s.width) / 2, y: baseY + 4, width: s.width, height: s.height });
  }

  const qr = await pdf.embedPng(
    await QRCode.toBuffer(d.verifyUrl, {
      type: 'png',
      margin: 0,
      width: 320,
      color: { dark: '#1B1F24', light: '#FBFAF6' },
    }),
  );
  const qrSize = 74;
  const qrX = W - 110 - 190 + (190 - qrSize) / 2;
  page.drawImage(qr, { x: qrX, y: baseY + 20, width: qrSize, height: qrSize });
  const verify = 'Scan or visit webwrightacademy.com/verify';
  page.drawText(verify, {
    x: W - 110 - 190 + (190 - sans.widthOfTextAtSize(verify, 8)) / 2,
    y: baseY + 8,
    size: 8,
    font: sans,
    color: MUTED,
  });

  centred(page, `Certificate number ${d.number}`, 50, mono, 9, MUTED);
  return pdf.save();
}
