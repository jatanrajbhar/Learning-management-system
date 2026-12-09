'use client';

import * as ToastPrimitive from '@radix-ui/react-toast';
import { X } from 'lucide-react';
import { useSyncExternalStore, type ReactNode } from 'react';
import { cn } from '../lib/cn';

export type ToastTone = 'neutral' | 'success' | 'warning' | 'error';

export interface ToastInput {
  title: ReactNode;
  description?: ReactNode;
  tone?: ToastTone;
  /** Milliseconds. Errors default to 8s, everything else to 5s. */
  duration?: number;
}

interface ToastItem extends ToastInput {
  id: number;
  open: boolean;
}

// Minimal external store so toast() can be called from anywhere (event handlers, mutations).
let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const EMPTY: ToastItem[] = [];

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function toast(input: ToastInput): number {
  const id = nextId++;
  items = [...items, { ...input, id, open: true }].slice(-4);
  emit();
  return id;
}

export function dismissToast(id: number) {
  items = items.map((t) => (t.id === id ? { ...t, open: false } : t));
  emit();
  // Remove after the exit animation.
  setTimeout(() => {
    items = items.filter((t) => t.id !== id);
    emit();
  }, 200);
}

const toneBar: Record<ToastTone, string> = {
  neutral: 'before:bg-primary',
  success: 'before:bg-success',
  warning: 'before:bg-accent',
  error: 'before:bg-error',
};

/** Mount once near the root of each app. */
export function Toaster() {
  const toasts = useSyncExternalStore(
    subscribe,
    () => items,
    () => EMPTY,
  );

  return (
    <ToastPrimitive.Provider swipeDirection="right" label="Notification">
      {toasts.map((t) => {
        const tone = t.tone ?? 'neutral';
        return (
          <ToastPrimitive.Root
            key={t.id}
            open={t.open}
            onOpenChange={(open) => {
              if (!open) dismissToast(t.id);
            }}
            duration={t.duration ?? (tone === 'error' ? 8000 : 5000)}
            type={tone === 'error' ? 'foreground' : 'background'}
            className={cn(
              'relative grid grid-cols-[1fr_auto] items-start gap-x-4 gap-y-1 overflow-hidden rounded-md border border-rule bg-surface py-3 pl-5 pr-3 text-ink shadow-overlay',
              "before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:content-['']",
              toneBar[tone],
              'data-[state=open]:animate-rise-in data-[state=closed]:animate-fade-out',
              'data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)] data-[swipe=cancel]:translate-x-0 data-[swipe=end]:animate-fade-out',
            )}
          >
            <ToastPrimitive.Title className="text-sm font-medium">{t.title}</ToastPrimitive.Title>
            <ToastPrimitive.Close
              aria-label="Dismiss"
              className="row-span-2 inline-flex size-7 items-center justify-center rounded-sm text-ink-muted hover:bg-sunken hover:text-ink"
            >
              <X aria-hidden className="size-4" strokeWidth={1.5} />
            </ToastPrimitive.Close>
            {t.description ? (
              <ToastPrimitive.Description className="text-sm text-ink-muted">
                {t.description}
              </ToastPrimitive.Description>
            ) : null}
          </ToastPrimitive.Root>
        );
      })}
      <ToastPrimitive.Viewport className="fixed bottom-0 right-0 z-[60] flex w-full max-w-sm flex-col gap-2 p-4 outline-none" />
    </ToastPrimitive.Provider>
  );
}
