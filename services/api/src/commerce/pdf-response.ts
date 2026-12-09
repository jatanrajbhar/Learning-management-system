import { StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import type { StorageService } from '../storage/storage.service.js';

/** Streams a private PDF from storage. Never cached by browsers or proxies. */
export async function pdfResponse(
  storage: StorageService,
  res: Response,
  file: { key: string; filename: string },
  disposition: 'inline' | 'attachment' = 'attachment',
): Promise<StreamableFile> {
  const object = await storage.get(file.key);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `${disposition}; filename="${encodeURIComponent(file.filename)}"`,
  );
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (object.length) res.setHeader('Content-Length', String(object.length));
  return new StreamableFile(object.body);
}
