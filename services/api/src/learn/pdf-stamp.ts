import fontkit from '@pdf-lib/fontkit';
import { degrees, PDFDocument, rgb } from 'pdf-lib';
import { fontBytes } from '../common/fonts.js';

const INK = rgb(0x1b / 255, 0x1f / 255, 0x24 / 255);

/**
 * Stamps every page of a study PDF with the student's name, email and the date (SPEC §2.4,
 * plan decision D8). The viewer cannot stop a determined student from keeping the bytes, so the
 * stamp is the real protection: every copy names its source. Runs on each request; study PDFs
 * are small.
 */
export async function stampPdf(
  source: Buffer,
  viewer: { name: string; email: string; date: Date },
): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(source, { ignoreEncryption: true, updateMetadata: false });
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(await fontBytes('IBMPlexSans-Regular'), { subset: true });
  const day = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeZone: 'Asia/Kolkata',
  }).format(viewer.date);
  const line = `${viewer.name} · ${viewer.email} · ${day} · Webwright Academy — for personal study only`;
  const diagonal = `${viewer.name} · ${viewer.email}`;

  for (const page of pdf.getPages()) {
    const { width, height } = page.getSize();
    const footSize = Math.max(6, Math.min(8, width / 80));
    const footWidth = font.widthOfTextAtSize(line, footSize);
    page.drawText(line, {
      x: Math.max(12, (width - footWidth) / 2),
      y: 10,
      size: footSize,
      font,
      color: INK,
      opacity: 0.55,
    });
    // A faint diagonal mark across the middle of the page.
    const size = Math.min(
      28,
      (Math.hypot(width, height) * 0.7) / Math.max(1, font.widthOfTextAtSize(diagonal, 1)),
    );
    const textWidth = font.widthOfTextAtSize(diagonal, size);
    const angle = Math.atan2(height, width);
    page.drawText(diagonal, {
      x: width / 2 - (Math.cos(angle) * textWidth) / 2,
      y: height / 2 - (Math.sin(angle) * textWidth) / 2,
      size,
      font,
      color: INK,
      opacity: 0.08,
      rotate: degrees((angle * 180) / Math.PI),
    });
  }
  return pdf.save();
}
