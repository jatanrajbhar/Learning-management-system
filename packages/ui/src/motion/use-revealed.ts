'use client';

import { useInView } from 'framer-motion';
import { useEffect, useState, type RefObject } from 'react';

/**
 * True once the element has scrolled into view. With `once` (the default and what every
 * storytelling section here wants), it stays true for good, and also catches the element already
 * being in view — or ending up scrolled past — without the IntersectionObserver ever reporting an
 * intersection: a hash-link jump, a restored scroll position, or an instant `scrollTo` can render
 * no intermediate frame for it to sample, so a plain "once" reveal would otherwise stay invisible
 * for good. A generous margin around the viewport further reduces the chance that an ordinary fast
 * scroll skips a short element altogether.
 */
export function useRevealed(
  ref: RefObject<Element | null>,
  { amount = 0.2, once = true }: { amount?: number; once?: boolean } = {},
): boolean {
  const inView = useInView(ref, { once, amount, margin: '200px 0px 200px 0px' });
  const [caughtUp, setCaughtUp] = useState(false);

  useEffect(() => {
    if (!once || inView || caughtUp) return;
    const alreadyPast = () => {
      const rect = ref.current?.getBoundingClientRect();
      if (rect && rect.top < window.innerHeight) setCaughtUp(true);
    };
    alreadyPast(); // Covers landing already past it (a hash jump, a restored scroll position).
    // Covers a later instant jump past it: a real `scrollTo` still dispatches a scroll event, even
    // with no intermediate frame for the observer to have sampled.
    window.addEventListener('scroll', alreadyPast, { passive: true });
    return () => window.removeEventListener('scroll', alreadyPast);
  }, [inView, once, caughtUp, ref]);

  return inView || caughtUp;
}
