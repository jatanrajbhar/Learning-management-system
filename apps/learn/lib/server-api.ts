import { cookies, headers } from 'next/headers';
import { unstable_rethrow } from 'next/navigation';

const API = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';
const LEARN_ORIGIN = process.env.NEXT_PUBLIC_LEARN_URL ?? 'http://localhost:3001';

export interface CurrentStudent {
  user: {
    id: string;
    fullName: string;
    email: string;
    emailVerified: boolean;
    mobile: string;
    stateCode: string;
    profession: string;
    referralCode: string;
    nickname: string | null;
    nameLocked: boolean;
  };
  session: { rememberMe: boolean; expiresAt: string };
}

/** Calls the API from a Server Component, forwarding the visitor's cookies and IP. */
export async function serverApi(path: string, body?: unknown): Promise<Response> {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  return fetch(`${API}/v1${path}`, {
    cache: 'no-store',
    method: body === undefined ? 'GET' : 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: {
      cookie: cookieStore.toString(),
      'user-agent': headerStore.get('user-agent') ?? '',
      'x-forwarded-for': headerStore.get('x-forwarded-for') ?? '',
      // Server-to-server call from LEARN itself: the API's CSRF check accepts its own origin.
      ...(body === undefined ? {} : { 'content-type': 'application/json', origin: LEARN_ORIGIN }),
    },
  });
}

/** JSON from the API, or null on 404. Other failures throw (and show the error page). */
export async function serverJson<T>(path: string, body?: unknown): Promise<T | null> {
  const res = await serverApi(path, body);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`API ${path} returned ${res.status}`);
  return (await res.json()) as T;
}

/** The signed-in student, or null. Never throws for a signed-out visitor. */
export async function getCurrentStudent(): Promise<CurrentStudent | null> {
  try {
    const res = await serverApi('/auth/me');
    if (!res.ok) return null;
    return (await res.json()) as CurrentStudent;
  } catch (error) {
    // Next signals dynamic rendering by throwing from cookies(); that must never be swallowed.
    unstable_rethrow(error);
    return null;
  }
}
