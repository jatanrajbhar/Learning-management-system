import { learnCsp, newNonce } from '@codeforge/config/security';
import { NextResponse, type NextRequest } from 'next/server';

const SESSION_COOKIES = ['codeforge_session', '__Host-codeforge_session'];

/** Pages that need a signed-in student. The real check is in app/(app)/layout.tsx and the API. */
const PROTECTED = [
  '/dashboard',
  '/account',
  '/checkout',
  '/courses',
  '/live',
  '/certificates',
  '/leaderboard',
  '/referrals',
];

/**
 * Runs before every page:
 * 1. An optimistic redirect to /login when there is no session cookie at all on a protected page.
 * 2. A fresh nonce and Content-Security-Policy (SPEC §4 "strict CSP"). Next.js reads the nonce from
 *    the request's CSP header and puts it on its own scripts; nothing without it can run.
 */
export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const isProtected = PROTECTED.some((p) => path === p || path.startsWith(`${p}/`));
  if (isProtected && !SESSION_COOKIES.some((name) => request.cookies.has(name))) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }

  const nonce = newNonce();
  const csp = learnCsp(nonce);
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only: not the API proxy, build assets or icons.
      source: '/((?!api|_next/static|_next/image|favicon.ico|icon|apple-icon|robots.txt).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
