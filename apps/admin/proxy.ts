import { adminCsp, newNonce } from '@codeforge/config/security';
import { NextResponse, type NextRequest } from 'next/server';

const SESSION_COOKIES = ['codeforge_admin', '__Host-codeforge_admin'];
/** Reachable without a session: the sign-in steps and the dev component specimen. */
const OPEN = ['/login', '/kit'];

/**
 * Runs before every page:
 * 1. An optimistic redirect to /login when there is no admin cookie at all. The real checks
 *    (session, two-factor, role, IP allow-list) run in app/(panel)/layout.tsx and in the API.
 * 2. A fresh nonce and Content-Security-Policy (SPEC §4). Next.js puts the nonce on its scripts.
 */
export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const open = OPEN.some((p) => path === p || path.startsWith(`${p}/`));
  if (!open && !SESSION_COOKIES.some((name) => request.cookies.has(name))) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    return NextResponse.redirect(url);
  }

  const nonce = newNonce();
  const csp = adminCsp(nonce);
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
      source: '/((?!api|_next/static|_next/image|favicon.ico|icon|apple-icon|robots.txt).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
