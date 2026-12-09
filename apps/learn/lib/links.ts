const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

export const siteLinks = {
  home: SITE,
  terms: `${SITE}/legal/terms`,
  privacy: `${SITE}/legal/privacy`,
  refund: `${SITE}/legal/refund`,
  grievance: `${SITE}/legal/grievance`,
  contact: `${SITE}/contact`,
};

/** Only same-site relative paths are accepted as post-login destinations (no open redirects). */
export function safeNext(next: string | string[] | undefined, fallback = '/dashboard'): string {
  const value = Array.isArray(next) ? next[0] : next;
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\'))
    return fallback;
  return value;
}
