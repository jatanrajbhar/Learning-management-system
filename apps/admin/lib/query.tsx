'use client';

import { toast } from '@codeforge/ui';
import { api, ApiRequestError } from '@codeforge/ui/api';
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: false },
        },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) return error.body.message;
  return 'Something went wrong. Please try again.';
}

/** GET an admin API path (relative to /api). The path is the cache key. */
export function useApi<T>(path: string | null, options: { refetchInterval?: number } = {}) {
  return useQuery({
    queryKey: [path],
    queryFn: () => api<T>(path!),
    enabled: Boolean(path),
    refetchInterval: options.refetchInterval,
  });
}

/**
 * A change to the API. On success, every cached query whose path starts with one of
 * `invalidate` is refreshed and an optional confirmation toast is shown; errors show a toast.
 */
export function useAction<TInput, TOutput = unknown>(
  fn: (input: TInput) => Promise<TOutput>,
  options: {
    invalidate?: string[];
    success?: string | ((out: TOutput) => string);
    silentError?: boolean;
  } = {},
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (out) => {
      await Promise.all(
        (options.invalidate ?? []).map((prefix) =>
          qc.invalidateQueries({
            predicate: (q) =>
              typeof q.queryKey[0] === 'string' && (q.queryKey[0] as string).startsWith(prefix),
          }),
        ),
      );
      if (options.success) {
        toast({
          title: typeof options.success === 'function' ? options.success(out) : options.success,
          tone: 'success',
        });
      }
    },
    onError: (error) => {
      if (!options.silentError) toast({ title: errorMessage(error), tone: 'error' });
    },
  });
}

/** Multipart upload through the /api proxy (PDFs, photographs). */
export async function upload<T>(path: string, form: FormData): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: 'POST',
    body: form,
    credentials: 'same-origin',
  });
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiRequestError(
      res.status,
      data && typeof data === 'object' && 'message' in data
        ? (data as never)
        : {
            statusCode: res.status,
            code: 'upload_failed',
            message: 'The upload failed. Please try again.',
          },
    );
  }
  return data as T;
}
