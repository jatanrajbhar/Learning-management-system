/**
 * Client-side mirror of the server's role check, used only to hide controls the role cannot
 * use. The API enforces every permission itself.
 */
export function can(granted: readonly string[], ...required: string[]): boolean {
  if (granted.includes('*')) return true;
  return required.every(
    (permission) =>
      granted.includes(permission) || granted.includes(`${permission.split('.')[0]}.*`),
  );
}

export const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});
export const rupees = (paise: number) => inr.format(paise / 100);

export const dateTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});
export const dateOnly = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeZone: 'Asia/Kolkata',
});

export const fmtDate = (v: string | Date | null | undefined) =>
  v ? dateTime.format(new Date(v)) : '—';
export const fmtDay = (v: string | Date | null | undefined) =>
  v ? dateOnly.format(new Date(v)) : '—';

/** "Full-Stack Web Development — Foundation" → "full-stack-web-development-foundation" */
export function toSlug(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/[\s-]+/g, '-')
    .slice(0, 80);
}
