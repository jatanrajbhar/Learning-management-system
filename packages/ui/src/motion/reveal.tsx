'use client';

/**
 * Scroll-reveal primitives shared by the three apps (CLAUDE.md "Motion"): editorial, restrained
 * animation — a quiet fade and a short rise into place, never a bounce or a spring. Every
 * component here honours prefers-reduced-motion by skipping straight to the end state, and never
 * gets stuck invisible if it mounts already scrolled past (see useRevealed).
 */
import { motion, useReducedMotion, type Variants } from 'framer-motion';
import { useRef, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { useRevealed } from './use-revealed';

type Direction = 'up' | 'down' | 'left' | 'right' | 'none';

const OFFSET: Record<Direction, { x?: number; y?: number }> = {
  up: { y: 28 },
  down: { y: -28 },
  left: { x: 28 },
  right: { x: -28 },
  none: {},
};

export interface RevealProps extends Omit<ComponentProps<typeof motion.div>, 'variants'> {
  /** Which way the content settles in from. "none" fades only — use it for dense text blocks. */
  direction?: Direction;
  /** Seconds before the animation starts, for staggering a row of items by hand. */
  delay?: number;
  /** Re-plays every time the element re-enters the viewport, instead of once. */
  repeat?: boolean;
  /** Fraction of the element that must be visible before it reveals (0–1). */
  amount?: number;
}

/** Fades and settles an element into place the first time it scrolls into view. Renders a <div>;
 *  wrap it around the real element (a <li>, a <section>, …) when you need other semantics. */
export function Reveal({
  direction = 'up',
  delay = 0,
  repeat = false,
  amount = 0.4,
  className,
  children,
  ...props
}: RevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const revealed = useRevealed(ref, { amount, once: !repeat });
  const reduceMotion = useReducedMotion();
  const offset = OFFSET[direction];
  const variants: Variants = {
    hidden: reduceMotion ? { opacity: 1 } : { opacity: 0, ...offset },
    show: {
      opacity: 1,
      x: 0,
      y: 0,
      transition: { duration: 0.6, delay, ease: [0.22, 1, 0.36, 1] },
    },
  };
  return (
    <motion.div
      ref={ref}
      className={cn(className)}
      initial="hidden"
      animate={revealed ? 'show' : 'hidden'}
      variants={variants}
      {...props}
    >
      {children}
    </motion.div>
  );
}

export interface RevealGroupProps extends Omit<ComponentProps<typeof motion.div>, 'variants'> {
  stagger?: number;
  amount?: number;
  children: ReactNode;
}

/** Reveals its RevealItem children one after another with a short stagger — a list of points, a
 *  row of cards. Renders a <div>. */
export function RevealGroup({
  stagger = 0.09,
  amount = 0.3,
  className,
  children,
  ...props
}: RevealGroupProps) {
  const ref = useRef<HTMLDivElement>(null);
  const revealed = useRevealed(ref, { amount });
  return (
    <motion.div
      ref={ref}
      className={cn(className)}
      initial="hidden"
      animate={revealed ? 'show' : 'hidden'}
      variants={{ show: { transition: { staggerChildren: stagger } } }}
      {...props}
    >
      {children}
    </motion.div>
  );
}

/** One child of a RevealGroup. Inherits the stagger timing from its parent. Renders a <div>. */
export function RevealItem({ direction = 'up', className, children, ...props }: RevealProps) {
  const reduceMotion = useReducedMotion();
  const offset = OFFSET[direction];
  return (
    <motion.div
      className={cn(className)}
      variants={{
        hidden: reduceMotion ? { opacity: 1 } : { opacity: 0, ...offset },
        show: { opacity: 1, x: 0, y: 0, transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] } },
      }}
      {...props}
    >
      {children}
    </motion.div>
  );
}
