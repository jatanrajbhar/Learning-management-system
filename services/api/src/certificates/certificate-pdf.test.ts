import { writeFile } from 'node:fs/promises';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { renderCertificate } from './certificate-pdf.js';

describe('certificate PDF', () => {
  it('renders a one-page landscape certificate with a QR code', async () => {
    const bytes = await renderCertificate({
      number: 'CFA-2026-000014',
      name: 'Aditi Ramachandran Rao',
      courseTitle: 'Full-Stack Web Development — Foundation',
      completedAt: new Date('2026-11-26T10:00:00+05:30'),
      verifyUrl: 'https://webwrightacademy.com/verify/Zk3J9u2mQ1xPq7Lr',
      signatory: { name: 'R. Iyer', title: 'Director, Webwright Academy' },
      signature: null,
      seal: null,
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect(width).toBeGreaterThan(height);
    expect(doc.getTitle()).toBe('Certificate CFA-2026-000014');
    if (process.env.PDF_SAMPLE_DIR)
      await writeFile(`${process.env.PDF_SAMPLE_DIR}/certificate.pdf`, bytes);
  });
});
