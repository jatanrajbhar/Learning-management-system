/** A spreadsheet must not run a cell as a formula (CSV injection). */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV with a byte-order mark, so spreadsheet programs read ₹ and Indian names correctly. */
export function toCsv(header: readonly string[], rows: readonly (readonly unknown[])[]): string {
  const BOM = String.fromCharCode(0xfeff);
  return `${BOM}${[header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** "2026-12-03 19:00" in Indian time. */
export const istStamp = (d: Date | null | undefined) =>
  d ? new Date(d.getTime() + 19_800_000).toISOString().replace('T', ' ').slice(0, 16) : '';

/** Sends rows as a CSV download named "<name>-<IST date>.csv". Return its result from the handler. */
export function sendCsv(
  res: { setHeader(name: string, value: string): unknown },
  name: string,
  header: readonly string[],
  rows: readonly (readonly unknown[])[],
): string {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    'attachment; filename="' + name + '-' + istStamp(new Date()).slice(0, 10) + '.csv"',
  );
  res.setHeader('Cache-Control', 'private, no-store');
  return toCsv(header, rows);
}
