import { cookies, headers } from 'next/headers';

const API = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

export interface CurrentAdmin {
  mfa: 'totp' | 'enrol' | 'complete';
  admin: {
    id: string;
    fullName: string;
    email: string;
    role: string;
    permissions: string[];
    recoveryCodesRemaining?: number;
  };
}

export async function getCurrentAdmin(): Promise<CurrentAdmin | null> {
  // Outside the try: reading request headers is what marks the page as dynamic, and
  // Next signals that by throwing, which must not be swallowed.
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  try {
    const res = await fetch(`${API}/v1/admin/auth/me`, {
      cache: 'no-store',
      headers: {
        cookie: cookieStore.toString(),
        'user-agent': headerStore.get('user-agent') ?? '',
        'x-forwarded-for': headerStore.get('x-forwarded-for') ?? '',
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as CurrentAdmin;
  } catch {
    return null;
  }
}

/** Where a partly signed-in admin must go next. */
export function stepPath(mfa: CurrentAdmin['mfa']): string {
  return mfa === 'enrol' ? '/login/setup' : mfa === 'totp' ? '/login/verify' : '/';
}
