import type { PriceBreakup } from '@codeforge/validation';
import { headers } from 'next/headers';

const API = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

/** Published content is cached and refreshed every five minutes (incremental static regeneration). */
export const REVALIDATE_SECONDS = 300;

/**
 * Server-side read from the public API. Returns null instead of throwing, so a page still
 * renders (with a fallback) if the API is briefly unavailable.
 */
export async function publicApi<T>(
  path: string,
  revalidate: number | false = REVALIDATE_SECONDS,
): Promise<T | null> {
  try {
    const res = await fetch(`${API}/v1/public${path}`, {
      ...(revalidate === false ? { cache: 'no-store' as const } : { next: { revalidate } }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/**
 * For detail pages (a course, a legal page): null only when the API says the item does not exist.
 * Any other failure throws, so Next.js keeps serving the previous version of the page (or builds
 * it on the first visit) instead of caching a "not found" page while the API is unreachable, as
 * happens during a Docker build or a brief outage.
 */
export async function publicApiItem<T>(path: string): Promise<T | null> {
  const res = await fetch(`${API}/v1/public${path}`, {
    next: { revalidate: REVALIDATE_SECONDS },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`API ${path} answered ${res.status}`);
  return (await res.json()) as T;
}

/** Uncached request on behalf of the visitor (forwards their IP for rate limits). */
export async function publicApiForVisitor(path: string): Promise<Response | null> {
  try {
    const headerStore = await headers();
    return await fetch(`${API}/v1/public${path}`, {
      cache: 'no-store',
      headers: {
        'x-forwarded-for': headerStore.get('x-forwarded-for') ?? '',
        'user-agent': headerStore.get('user-agent') ?? '',
      },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return null;
  }
}

// ----- Response types (mirroring services/api/src/public) -----

export interface PublicCourse {
  slug: string;
  title: string;
  subtitle: string | null;
  description: string;
  validityDays: number;
  price: PriceBreakup;
  stats: {
    chapters: number;
    subChapters: number;
    recordedMinutes: number;
    questionsPerTest: number;
    questionPool: number;
    passMark: number;
  };
  faculty: { slug: string; name: string; designation: string; photoUrl: string | null }[];
  chapters: {
    position: number;
    title: string;
    summary: string | null;
    subChapters: { position: number; title: string; durationSec: number | null }[];
  }[];
  plannedChapters: string[];
}

export interface PublicFaculty {
  slug: string;
  name: string;
  designation: string;
  bio: string;
  photoUrl: string | null;
  courses: { slug: string; title: string }[];
}

export interface FaqCategory {
  slug: string;
  name: string;
  faqs: { id: string; question: string; answer: string }[];
}

export interface LegalSummary {
  slug: string;
  title: string;
  summary: string | null;
  isDraft: boolean;
  updatedAt: string;
}

export interface LegalDocument extends LegalSummary {
  version: number;
  body: string;
  effectiveFrom: string | null;
}

export interface SiteInfo {
  legalName: string;
  gstin: string;
  address: string;
  isPlaceholder: boolean;
  supportEmail: string;
  grievanceOfficer: { name: string; email: string; phone: string };
}

export interface Offer {
  code: string;
  description: string | null;
  type: 'PERCENT' | 'FLAT';
  value: number;
  maxDiscountPaise: number | null;
  validUntil: string | null;
}

export const getCourses = async () =>
  (await publicApi<{ courses: PublicCourse[] }>('/courses'))?.courses ?? [];
export const getCourse = (slug: string) =>
  publicApiItem<PublicCourse>(`/courses/${encodeURIComponent(slug)}`);
export const getFaculty = async () =>
  (await publicApi<{ faculty: PublicFaculty[] }>('/faculty'))?.faculty ?? [];
export const getFaqs = async () =>
  (await publicApi<{ categories: FaqCategory[] }>('/faqs'))?.categories ?? [];
export const getLegalList = async () =>
  (await publicApi<{ documents: LegalSummary[] }>('/legal'))?.documents ?? [];
export const getLegal = (slug: string) =>
  publicApiItem<LegalDocument>(`/legal/${encodeURIComponent(slug)}`);
export const getSiteInfo = () => publicApi<SiteInfo>('/site-info');
export const getOffers = async () =>
  (await publicApi<{ offers: Offer[] }>('/offers', 60))?.offers ?? [];
