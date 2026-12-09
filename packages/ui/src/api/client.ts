/**
 * Browser-side API helpers for LEARN and ADMIN. Requests go to the app's own /api proxy
 * (same origin), so session cookies stay host-only on that app's domain.
 */
import type { ApiErrorBody } from '@codeforge/validation';

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const NETWORK_ERROR: ApiErrorBody = {
  statusCode: 0,
  code: 'network_error',
  message: 'We could not reach the server. Check your connection and try again.',
};

export async function api<T = unknown>(
  path: string,
  init: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      credentials: 'same-origin',
      headers: init.body === undefined ? {} : { 'content-type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiRequestError(0, NETWORK_ERROR);
  }
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const body =
      data && typeof data === 'object' && 'message' in data
        ? (data as ApiErrorBody)
        : {
            ...NETWORK_ERROR,
            statusCode: res.status,
            message: 'Something went wrong. Please try again.',
          };
    throw new ApiRequestError(res.status, body);
  }
  return data as T;
}

/**
 * Copies server field errors onto a react-hook-form instance and returns the message to show
 * above the form.
 */
export function applyServerErrors(
  error: unknown,
  setError: (name: never, error: { type: string; message: string }) => void,
  knownFields: readonly string[],
): string {
  if (!(error instanceof ApiRequestError)) return 'Something went wrong. Please try again.';
  for (const [field, message] of Object.entries(error.body.fieldErrors ?? {})) {
    if (knownFields.includes(field)) setError(field as never, { type: 'server', message });
  }
  return error.body.message;
}
