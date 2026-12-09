export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(
  /\/$/,
  '',
);
export const LEARN_URL = (process.env.NEXT_PUBLIC_LEARN_URL ?? 'http://localhost:3001').replace(
  /\/$/,
  '',
);
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';

export const NAV = [
  { href: '/courses', label: 'Courses' },
  { href: '/faculty', label: 'Faculty' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/faq', label: 'Questions' },
  { href: '/contact', label: 'Contact' },
] as const;

/** Social profiles are shown only once real addresses are configured. */
export const SOCIAL = [
  { label: 'LinkedIn', href: process.env.NEXT_PUBLIC_SOCIAL_LINKEDIN ?? '' },
  { label: 'YouTube', href: process.env.NEXT_PUBLIC_SOCIAL_YOUTUBE ?? '' },
].filter((s) => s.href);

/** Enrol: LEARN checkout carries the course and coupon (SPEC §0 cross-site flow). */
export function enrolUrl(courseSlug: string, coupon?: string): string {
  const query = new URLSearchParams({ course: courseSlug });
  if (coupon) query.set('coupon', coupon);
  return `${LEARN_URL}/checkout?${query.toString()}`;
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  return `${Number.isInteger(hours) ? hours : hours.toFixed(1)} hours`;
}

export const dateIst = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'long',
  timeZone: 'Asia/Kolkata',
});

/** "1 chapter", "6 chapters". */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}
