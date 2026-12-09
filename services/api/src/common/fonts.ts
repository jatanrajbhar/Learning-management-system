import { readFile } from 'node:fs/promises';

export type FontName =
  | 'IBMPlexSans-Regular'
  | 'IBMPlexSans-SemiBold'
  | 'IBMPlexMono-Regular'
  | 'SourceSerif4-Semibold'
  | 'SourceSerif4-It';

// assets/ sits next to src/ and dist/, so the same relative path works in tests and builds.
const DIR = new URL('../../assets/fonts/', import.meta.url);
const cache = new Map<FontName, Promise<Buffer>>();

/** TTF bytes for embedding in PDFs (SIL Open Font Licence: assets/fonts/OFL.txt, OFL-SourceSerif4.md). */
export function fontBytes(name: FontName): Promise<Buffer> {
  let bytes = cache.get(name);
  if (!bytes) {
    bytes = readFile(new URL(`${name}.ttf`, DIR));
    cache.set(name, bytes);
  }
  return bytes;
}
