'use client';

/** A background or decorative layer that drifts slightly slower/faster than the page scrolls. */
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { useRef, type ReactNode } from 'react';
import { cn } from '../lib/cn';

export function ParallaxLayer({
  speed = 0.2,
  className,
  children,
}: {
  /** 0 = pinned to the page; positive drifts down slower, negative drifts up. Keep small (±0.4). */
  speed?: number;
  className?: string;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] });
  const range: [string, string] = reduceMotion
    ? ['0%', '0%']
    : [`-${speed * 100}%`, `${speed * 100}%`];
  const y = useTransform(scrollYProgress, [0, 1], range);
  return (
    <div
      ref={ref}
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <motion.div style={{ y }} className="absolute inset-0">
        {children}
      </motion.div>
    </div>
  );
}

/** A thin rule, fixed to the top of the viewport, that fills as the reader moves down the page —
 *  a quiet sense of progress through the story rather than a literal loading bar. */
export function ScrollProgressRule({ className }: { className?: string }) {
  const { scrollYProgress } = useScroll();
  return (
    <motion.div
      aria-hidden
      className={cn('fixed inset-x-0 top-0 z-50 h-0.5 origin-left bg-accent', className)}
      style={{ scaleX: scrollYProgress }}
    />
  );
}
