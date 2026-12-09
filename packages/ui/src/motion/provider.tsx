'use client';

/**
 * Wrap an app's root layout in this once. It makes every `motion.*` element in the app — however
 * deep, including ones rendered straight from a Server Component — skip straight to its end state
 * when the visitor has "reduce motion" set at the OS level (CLAUDE.md "always inert when the
 * visitor has reduced motion set"), without every component needing its own check.
 */
import { MotionConfig } from 'framer-motion';
import type { ReactNode } from 'react';

export function MotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
