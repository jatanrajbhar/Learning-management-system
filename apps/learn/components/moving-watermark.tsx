'use client';

import { useEffect, useState } from 'react';

const POSITIONS = [
  { top: '8%', left: '6%' },
  { top: '14%', left: '58%' },
  { top: '44%', left: '30%' },
  { top: '70%', left: '8%' },
  { top: '76%', left: '54%' },
  { top: '36%', left: '64%' },
];

const time = () =>
  new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(new Date());

/**
 * Moving watermark over the player (SPEC §2.4): name, masked mobile and the current time, at low
 * opacity, moving every few seconds. Screen capture cannot be prevented on every device; a
 * recording that names its source is the deterrent, with DRM and the Terms.
 */
export function MovingWatermark({ name, mobile }: { name: string; mobile: string }) {
  const [state, setState] = useState({ index: 0, visible: true, stamp: '' });

  useEffect(() => {
    let hide: ReturnType<typeof setTimeout> | undefined;
    const move = () => {
      setState((s) => ({ ...s, visible: false }));
      hide = setTimeout(() => {
        setState((s) => ({
          index:
            (s.index + 1 + Math.floor(Math.random() * (POSITIONS.length - 1))) % POSITIONS.length,
          visible: true,
          stamp: time(),
        }));
      }, 200);
    };
    const first = setTimeout(move, 0);
    const timer = setInterval(move, 7000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      if (hide) clearTimeout(hide);
    };
  }, []);

  const pos = POSITIONS[state.index]!;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute z-10 select-none font-mono text-[11px] leading-tight text-white transition-opacity duration-200 [text-shadow:0_0_2px_rgba(0,0,0,0.6)] sm:text-xs"
      style={{ ...pos, opacity: state.visible ? 0.32 : 0 }}
    >
      <div>{name}</div>
      <div>
        {mobile} · {state.stamp}
      </div>
    </div>
  );
}
