'use client';

import { Button } from '@codeforge/ui';
import {
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useTransform,
} from '@codeforge/ui/motion';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FloatingBook } from './floating-book';

/*
 * The homepage opening is one picture: a student's room at night, a desk, and on the desk a
 * monitor showing this site — the intro and a programming reference whose pages keep turning. The
 * page starts with the camera so close that the monitor's screen fills the window; scrolling pulls
 * the camera back (a single zoom about a fixed point, so it reads as one image) until the whole
 * room is in view,
 * with notes written on the walls around it. At the end the bottom of the frame shades into the
 * page colour so the content below continues from it.
 *
 * Everything is laid out in scene units. The screen is 1440 × 900 units — a real desktop page —
 * so at the start the camera's scale is about 1 and the screen's text is as crisp as normal text.
 */

const W = 6400;
const H = 4000;
const SCREEN = { x: 2480, y: 1000, w: 1440, h: 900 };
const START_FOCUS = { x: SCREEN.x + SCREEN.w / 2, y: SCREEN.y + SCREEN.h / 2 };
const END = { x: 3200, y: 2050 };
/** Phones end wider than "cover" so the room reads, with the desk high enough to clear the shade. */
const NARROW = 768;
const NARROW_END = { span: 3000, focus: { x: 3200, y: 2700 } };

/** Scroll progress → zoom progress: a hold at the start, a pause on the monitor, a hold at the end. */
const P_STOPS = [0, 0.05, 0.36, 0.5, 0.84, 1];
const T_STOPS = [0, 0, 0.3, 0.36, 1, 1];

function zoomProgress(p: number) {
  for (let i = 1; i < P_STOPS.length; i++) {
    if (p <= P_STOPS[i]!) {
      const a = P_STOPS[i - 1]!;
      const b = P_STOPS[i]!;
      const f = b === a ? 1 : (p - a) / (b - a);
      const eased = f * f * (3 - 2 * f);
      return T_STOPS[i - 1]! + (T_STOPS[i]! - T_STOPS[i - 1]!) * eased;
    }
  }
  return 1;
}

interface Viewport {
  w: number;
  h: number;
}

/** Start: the screen covers the window. End: the room covers the window (wider on phones). */
function scales(vp: Viewport) {
  const s0 = Math.max(vp.w / SCREEN.w, vp.h / SCREEN.h);
  const s1 = vp.w < NARROW ? vp.w / NARROW_END.span : Math.max(vp.w / W, vp.h / H);
  return { s0, s1 };
}

function cameraTransform(p: number, vp: Viewport) {
  const { s0, s1 } = scales(vp);
  const END_FOCUS = vp.w < NARROW ? NARROW_END.focus : END;
  const t = zoomProgress(p);
  const s = s0 * Math.pow(s1 / s0, t);
  // The one scene point that stays put on screen while the camera zooms between the two framings.
  const k = s0 - s1;
  const px = (s0 * START_FOCUS.x - s1 * END_FOCUS.x) / k;
  const py = (s0 * START_FOCUS.y - s1 * END_FOCUS.y) / k;
  const qx = vp.w / 2 - s0 * (START_FOCUS.x - px);
  const qy = vp.h / 2 - s0 * (START_FOCUS.y - py);
  return `translate3d(${qx}px, ${qy}px, 0) scale(${s}) translate(${-px}px, ${-py}px)`;
}

// A desktop guess for the server render; corrected on the client before anyone scrolls.
const GUESS: Viewport = { w: 1440, h: 836 };

export interface SceneFigure {
  value: string;
  label: string;
}

export function StudyScene({
  curriculumHref,
  figures,
  lectureNote,
}: {
  curriculumHref: string;
  figures: SceneFigure[];
  lectureNote: string;
}) {
  const section = useRef<HTMLElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const [vp, setVp] = useState<Viewport>(GUESS);
  const vpRef = useRef(vp);
  const { scrollYProgress } = useScroll({ target: section, offset: ['start start', 'end end'] });
  const transform = useMotionValue(cameraTransform(0, GUESS));

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const measure = () => {
      const next = { w: el.clientWidth, h: el.clientHeight };
      vpRef.current = next;
      setVp(next);
      transform.set(cameraTransform(reduce ? 0 : scrollYProgress.get(), next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [reduce, scrollYProgress, transform]);

  useMotionValueEvent(scrollYProgress, 'change', (p) => {
    if (!reduce) transform.set(cameraTransform(p, vpRef.current));
  });

  const browserBar = useTransform(scrollYProgress, [0.04, 0.16], [0, 1]);
  const cue = useTransform(scrollYProgress, [0, 0.04], [1, 0]);
  const notes = useTransform(scrollYProgress, [0.68, 0.84], [0, 1]);
  const shade = useTransform(scrollYProgress, [0.8, 0.97], [0, 1]);
  const closing = useTransform(scrollYProgress, [0.86, 0.98], [0, 1]);
  const closingY = useTransform(scrollYProgress, [0.86, 0.98], [24, 0]);

  // How much of the screen the window shows at the start: the intro is laid out to fit in it.
  const { s0 } = scales(vp);
  const visible = { w: Math.min(SCREEN.w, vp.w / s0), h: Math.min(SCREEN.h, vp.h / s0) };

  return (
    <section
      ref={section}
      aria-labelledby="hero-title"
      className="relative bg-canvas"
      style={{ height: reduce ? 'calc(100svh - 4rem)' : '440vh' }}
    >
      <div
        ref={frame}
        className="sticky top-16 h-[calc(100svh-4rem)] overflow-hidden bg-[#0b0a08] [--color-focus:var(--color-accent)]"
      >
        <motion.div
          className="absolute left-0 top-0"
          style={{ width: W, height: H, transform, transformOrigin: '0 0' }}
        >
          <Room />

          {/* The monitor's screen: this site, at real size. */}
          <div
            className="absolute overflow-hidden bg-canvas"
            style={{ left: SCREEN.x, top: SCREEN.y, width: SCREEN.w, height: SCREEN.h }}
          >
            <div
              aria-hidden
              className="screen-glow absolute left-1/2 top-[62%] h-[70%] w-[70%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(201_164_92/0.16),transparent)] [animation:screen-flicker_7s_ease-in-out_infinite]"
            />
            <span
              aria-hidden
              className="pointer-events-none absolute -right-24 -top-40 select-none font-serif text-[52rem] leading-none text-ink/[0.03]"
            >
              {'{}'}
            </span>

            <motion.div
              aria-hidden
              style={{ opacity: reduce ? 0 : browserBar }}
              className="absolute inset-x-0 top-0 z-10 flex h-[52px] items-center gap-5 border-b border-rule bg-surface px-5"
            >
              <span className="flex gap-2">
                <span className="size-3 rounded-full bg-[#5a3a35]" />
                <span className="size-3 rounded-full bg-[#5a4c30]" />
                <span className="size-3 rounded-full bg-[#34483a]" />
              </span>
              <span className="flex h-8 flex-1 items-center rounded-sm bg-sunken px-4 font-mono text-[15px] text-ink-subtle">
                webwrightacademy.com
              </span>
            </motion.div>

            <div
              className="@container absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center px-6 text-center"
              style={{ width: visible.w, height: visible.h }}
            >
              <p className="flex items-center gap-3 font-mono text-[12px] uppercase tracking-[0.14em] text-accent">
                <span aria-hidden className="h-px w-8 bg-accent" />
                Webwright Academy · Full-stack web development
                <span aria-hidden className="h-px w-8 bg-accent" />
              </p>
              <h1
                id="hero-title"
                className="mt-5 font-serif text-[46px] font-medium leading-[0.98] tracking-[-0.02em] text-ink @min-[700px]:text-[80px]"
              >
                Build for the web, <em className="text-accent">end to end.</em>
              </h1>
              <p className="mt-4 max-w-[38rem] text-[17px] leading-relaxed text-ink-muted @min-[700px]:text-[19px]">
                JavaScript, React, Node.js and SQL, taught concept by concept: recorded lectures, a
                short test after each, and live classes with working engineers.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
                <Button asChild size="lg" variant="accent" className="px-7">
                  <Link href={curriculumHref}>See the curriculum</Link>
                </Button>
                <a
                  href="#case"
                  className="text-sm font-medium text-ink-muted underline decoration-rule-strong underline-offset-4 hover:text-ink"
                >
                  See one feature, every layer
                </a>
              </div>
              <FloatingBook className="mt-10 w-[min(560px,86cqw)] @min-[700px]:mt-12" />
            </div>
          </div>

          <motion.div style={{ opacity: reduce ? 0 : notes }} className="pointer-events-none hidden md:block">
            <Note x={2560} y={520} w={1300} label="On the screen">
              {lectureNote}
            </Note>
            <Note x={1600} y={1580} w={800} label="Pinned up">
              A short test closes every lecture.
            </Note>
            <Note x={5440} y={1780} w={860} label="On the wall">
              A numbered certificate anyone can check by QR code.
            </Note>
            <Note x={4080} y={2560} w={820} label="Under the lamp">
              Live classes with the faculty, recorded and added to the course afterwards.
            </Note>
            <Note x={480} y={2560} w={940} label="On the desk">
              From the first line of JavaScript to an app deployed and live.
            </Note>
          </motion.div>
        </motion.div>

        {/* Scroll cue, gone as soon as the camera starts to move. */}
        <motion.p
          aria-hidden
          style={{ opacity: reduce ? 0 : cue }}
          className="pointer-events-none absolute bottom-6 right-6 flex flex-col items-center gap-2 font-mono md:right-10 text-[11px] uppercase tracking-[0.2em] text-ink-subtle"
        >
          Scroll
          <span className="h-8 w-px bg-ink-subtle/60" />
        </motion.p>

        {/* The bottom of the frame shades into the page, and the close of the opening sits on it. */}
        <motion.div
          aria-hidden
          style={{ opacity: reduce ? 0 : shade }}
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[50%] bg-[linear-gradient(to_bottom,transparent,rgb(14_13_11/0.88)_50%,var(--color-canvas)_90%)] md:h-[34%]"
        />
        <motion.div
          style={reduce ? { opacity: 0 } : { opacity: closing, y: closingY }}
          className="absolute inset-x-0 bottom-0 mx-auto flex max-w-page flex-col gap-6 px-4 pb-8 md:flex-row md:items-end md:justify-between md:px-8 md:pb-12"
        >
          <p className="max-w-xl font-serif text-[2rem] font-medium leading-[1.05] text-ink md:text-[2.75rem]">
            A course you follow from your own desk, <em className="text-accent">at your own hour.</em>
          </p>
          {figures.length ? (
            <dl className="grid shrink-0 grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
              {figures.map((f) => (
                <div key={f.label} className="flex flex-col">
                  <dd className="font-serif text-3xl font-medium lining-nums text-ink md:text-4xl">{f.value}</dd>
                  <dt className="text-xs text-ink-subtle">{f.label}</dt>
                </div>
              ))}
            </dl>
          ) : null}
        </motion.div>
      </div>
    </section>
  );
}

/** A note written on the room itself: a short brass rule, a label, a sentence. Scene units. */
function Note({
  x,
  y,
  w = 900,
  align = 'left',
  label,
  children,
}: {
  x: number;
  y: number;
  w?: number;
  align?: 'left' | 'right';
  label: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`absolute flex flex-col gap-6 ${align === 'right' ? 'items-end text-right' : ''}`}
      style={{ left: align === 'right' ? x - w : x, top: y, width: w }}
    >
      <span className="flex items-center gap-6 font-mono text-[54px] uppercase tracking-[0.12em] text-accent">
        <span className="h-[6px] w-40 bg-accent" />
        {label}
      </span>
      <span className="font-serif text-[104px] italic leading-[1.08] text-ink">{children}</span>
    </div>
  );
}

/** The room, drawn in scene units. Night outside; the monitor and a brass lamp light the desk. */
function Room() {
  return (
    <svg
      aria-hidden
      className="absolute left-0 top-0 overflow-visible"
      width={W}
      height={H}
      viewBox={`0 0 ${W} ${H}`}
    >
      <defs>
        <linearGradient id="ss-wall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#14120f" />
          <stop offset="1" stopColor="#1c1813" />
        </linearGradient>
        <radialGradient id="ss-monitor-glow" cx="3200" cy="1450" r="2100" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#e0be77" stopOpacity="0.16" />
          <stop offset="0.5" stopColor="#e0be77" stopOpacity="0.05" />
          <stop offset="1" stopColor="#e0be77" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="ss-lamp-glow" cx="4820" cy="1900" r="1300" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f3cf86" stopOpacity="0.28" />
          <stop offset="1" stopColor="#f3cf86" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ss-cone" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f6d896" stopOpacity="0.34" />
          <stop offset="1" stopColor="#f6d896" stopOpacity="0.02" />
        </linearGradient>
        <linearGradient id="ss-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#081020" />
          <stop offset="1" stopColor="#1a2840" />
        </linearGradient>
        <linearGradient id="ss-desk-top" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4a3524" />
          <stop offset="1" stopColor="#2e2117" />
        </linearGradient>
        <linearGradient id="ss-floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#120f0c" />
          <stop offset="1" stopColor="#080706" />
        </linearGradient>
      </defs>

      {/* Wall, wainscot, floor and rug — extended well past the edges for very wide windows. */}
      <rect x={-4000} y={-2000} width={14400} height={5600} fill="url(#ss-wall)" />
      <rect x={-4000} y={2920} width={14400} height={680} fill="#110f0c" />
      <rect x={-4000} y={2900} width={14400} height={22} fill="#2c251c" />
      <rect x={-4000} y={3600} width={14400} height={2400} fill="url(#ss-floor)" />
      {[3700, 3830, 3990].map((y) => (
        <rect key={y} x={-4000} y={y} width={14400} height={4} fill="#1d1813" />
      ))}
      <ellipse cx={3200} cy={3840} rx={2300} ry={190} fill="#3a1820" opacity={0.55} />
      <rect x={-4000} y={-2000} width={14400} height={5600} fill="url(#ss-monitor-glow)" />

      {/* Window: a night sky over the city. */}
      <rect x={200} y={420} width={1320} height={1640} rx={10} fill="#2b241b" />
      <rect x={250} y={470} width={1220} height={1540} fill="url(#ss-sky)" />
      {[
        [340, 560, 5], [520, 700, 3], [760, 540, 4], [980, 820, 3], [1180, 600, 5], [1380, 900, 3],
        [430, 1000, 3], [870, 1080, 4], [1300, 1180, 3], [640, 880, 2], [1110, 1000, 2],
      ].map(([cx, cy, r]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill="#efe6cf" opacity={0.75} />
      ))}
      <circle cx={1180} cy={760} r={78} fill="#efe3c3" opacity={0.92} />
      <circle cx={1214} cy={736} r={70} fill="#0d1628" />
      <path
        d="M250 2010 V1700 H330 V1560 H450 V1640 H520 V1460 H640 V1610 H740 V1520 H860 V1700 H920 V1420 H1040 V1600 H1130 V1500 H1250 V1660 H1330 V1580 H1470 V2010 Z"
        fill="#070b13"
      />
      {[
        [350, 1600], [470, 1700], [560, 1520], [580, 1600], [680, 1660], [790, 1580], [950, 1480],
        [980, 1560], [1070, 1660], [1170, 1560], [1280, 1720], [1380, 1640], [990, 1640],
      ].map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={22} height={30} fill="#e0be77" opacity={0.7} />
      ))}
      <rect x={850} y={470} width={22} height={1540} fill="#2b241b" />
      <rect x={250} y={1230} width={1220} height={22} fill="#2b241b" />
      <rect x={160} y={2050} width={1400} height={56} fill="#3a3025" />
      <path d="M60 340 H330 C300 900 360 1500 290 2240 H60 Z" fill="#3b1a22" />
      <path d="M140 360 C130 1000 170 1600 130 2240" stroke="#2a1218" strokeWidth={10} fill="none" />
      <path d="M230 360 C220 1000 260 1600 220 2240" stroke="#2a1218" strokeWidth={10} fill="none" />
      <rect x={20} y={300} width={1600} height={40} rx={20} fill="#4a3b2b" />

      {/* Pinboard with notes. */}
      <rect x={1640} y={640} width={700} height={880} rx={8} fill="#2a2118" />
      <rect x={1670} y={670} width={640} height={820} fill="#5a4630" />
      {[
        { x: 1700, y: 710, r: -4, c: '#e6d79e', t: 'await fetch()' },
        { x: 1990, y: 730, r: 3, c: '#e5c2b8', t: 'GET → 200' },
        { x: 1720, y: 1060, r: 2, c: '#c6d8b4', t: 'deps: [id]' },
        { x: 2000, y: 1090, r: -3, c: '#efe6d2', t: 'Live class · Thu' },
      ].map((n) => (
        <g key={n.t} transform={`rotate(${n.r} ${n.x + 140} ${n.y + 140})`}>
          <rect x={n.x} y={n.y} width={280} height={280} fill={n.c} />
          <circle cx={n.x + 140} cy={n.y + 22} r={12} fill="#7a2131" />
          <text
            x={n.x + 24}
            y={n.y + 120}
            style={{ fontFamily: 'var(--font-display), Georgia, serif' }}
            fontStyle="italic"
            fontSize={44}
            fill="#2a241c"
          >
            {n.t}
          </text>
          <rect x={n.x + 24} y={n.y + 170} width={200} height={8} fill="#2a241c" opacity={0.18} />
          <rect x={n.x + 24} y={n.y + 206} width={150} height={8} fill="#2a241c" opacity={0.18} />
        </g>
      ))}

      {/* Shelf of books and the framed certificate. */}
      <rect x={4320} y={900} width={1100} height={34} fill="#3a2c1f" />
      <rect x={4400} y={934} width={30} height={110} fill="#2a2017" />
      <rect x={5310} y={934} width={30} height={110} fill="#2a2017" />
      {[
        { w: 90, h: 360, c: '#6e1d2c', t: 'JAVASCRIPT' },
        { w: 70, h: 320, c: '#1f3a2e' },
        { w: 100, h: 380, c: '#8a6a2e', t: 'REACT' },
        { w: 60, h: 300, c: '#d9cdb3' },
        { w: 80, h: 340, c: '#2a3550', t: 'SQL' },
        { w: 66, h: 310, c: '#5a1a26' },
        { w: 74, h: 350, c: '#3a3025' },
      ].reduce<{ x: number; els: ReactNode[] }>(
        (acc, b) => {
          acc.els.push(
            <g key={acc.x}>
              <rect x={acc.x} y={900 - b.h} width={b.w} height={b.h} fill={b.c} />
              <rect x={acc.x} y={900 - b.h + 30} width={b.w} height={6} fill="#c9a45c" opacity={0.6} />
              {b.t ? (
                <text
                  transform={`translate(${acc.x + b.w / 2 + 12} ${900 - 40}) rotate(-90)`}
                  style={{ fontFamily: 'var(--font-plex-mono), monospace' }}
                  fontSize={34}
                  fill="#efe6cf"
                  opacity={0.85}
                >
                  {b.t}
                </text>
              ) : null}
            </g>,
          );
          acc.x += b.w + 8;
          return acc;
        },
        { x: 4440, els: [] },
      ).els}
      <g transform="rotate(14 5160 900)">
        <rect x={5040} y={560} width={84} height={340} fill="#2c4a3a" />
      </g>
      <rect x={5460} y={1120} width={760} height={600} rx={6} fill="#3a2f22" />
      <rect x={5500} y={1160} width={680} height={520} fill="#ede3cd" />
      <text x={5840} y={1290} textAnchor="middle" style={{ fontFamily: 'var(--font-display), Georgia, serif' }} fontSize={58} fill="#2a241c">
        Certificate
      </text>
      <text x={5840} y={1350} textAnchor="middle" style={{ fontFamily: 'var(--font-display), Georgia, serif' }} fontStyle="italic" fontSize={34} fill="#6a5f4f">
        Full-Stack Web Development — Foundation
      </text>
      <rect x={5600} y={1420} width={480} height={8} fill="#2a241c" opacity={0.2} />
      <rect x={5640} y={1460} width={400} height={8} fill="#2a241c" opacity={0.2} />
      <circle cx={6070} cy={1590} r={52} fill="#7a2131" />
      <circle cx={6070} cy={1590} r={36} fill="none" stroke="#c9a45c" strokeWidth={4} />
      <rect x={5560} y={1600} width={160} height={80} fill="#2a241c" opacity={0.85} />
      <rect x={5576} y={1616} width={128} height={48} fill="#ede3cd" />

      {/* Lamp light, behind the desk objects. */}
      <rect x={-4000} y={-2000} width={14400} height={5600} fill="url(#ss-lamp-glow)" />
      <polygon points="4720,1670 4940,1600 5440,2330 4180,2330" fill="url(#ss-cone)" />

      {/* Desk. */}
      <polygon points="700,2250 5700,2250 5840,2380 560,2380" fill="url(#ss-desk-top)" />
      <rect x={560} y={2380} width={5280} height={110} fill="#22180f" />
      <rect x={560} y={2380} width={5280} height={6} fill="#5a4330" opacity={0.6} />
      <rect x={640} y={2490} width={120} height={1150} fill="#1c140d" />
      <rect x={5640} y={2490} width={120} height={1150} fill="#1c140d" />
      <rect x={4500} y={2490} width={1080} height={1010} fill="#1a130c" />
      {[2520, 2850, 3180].map((y) => (
        <g key={y}>
          <rect x={4530} y={y} width={1020} height={300} fill="#20170f" stroke="#2c2117" strokeWidth={6} />
          <rect x={4960} y={y + 140} width={160} height={20} rx={10} fill="#c9a45c" />
        </g>
      ))}

      {/* Plant. */}
      <ellipse cx={830} cy={2050} rx={60} ry={190} transform="rotate(-24 830 2050)" fill="#1f3a2a" />
      <ellipse cx={900} cy={1990} rx={55} ry={210} transform="rotate(8 900 1990)" fill="#264632" />
      <ellipse cx={980} cy={2060} rx={58} ry={180} transform="rotate(34 980 2060)" fill="#1c3426" />
      <polygon points="760,2150 1040,2150 1010,2310 790,2310" fill="#6b3b2a" />
      <rect x={750} y={2140} width={300} height={30} fill="#7c4633" />

      {/* Stack of books. */}
      <rect x={1100} y={2220} width={660} height={90} fill="#1f3a2e" />
      <rect x={1130} y={2140} width={620} height={80} fill="#6e1d2c" />
      <rect x={1080} y={2070} width={640} height={70} fill="#d9cdb3" />
      <rect x={1150} y={1990} width={600} height={80} fill="#8a6a2e" />
      <text x={1450} y={2195} textAnchor="middle" style={{ fontFamily: 'var(--font-plex-mono), monospace' }} fontSize={36} fill="#efe6cf">
        NODE.JS IN PRACTICE
      </text>
      <text x={1450} y={2045} textAnchor="middle" style={{ fontFamily: 'var(--font-plex-mono), monospace' }} fontSize={34} fill="#1b1814">
        THE REACT HANDBOOK
      </text>
      {[2110, 2120, 2130].map((y) => (
        <rect key={y} x={1100} y={y} width={600} height={3} fill="#a89c84" />
      ))}

      {/* Open notebook and pen. */}
      <polygon points="1900,2290 2520,2290 2580,2360 1850,2360" fill="#ece3cf" />
      <rect x={2205} y={2290} width={6} height={70} fill="#b9ad94" />
      {[2305, 2322, 2339].map((y) => (
        <rect key={y} x={1930} y={y} width={240} height={4} fill="#9e937c" opacity={0.6} />
      ))}
      <rect x={2380} y={2296} width={240} height={12} rx={6} fill="#7a2131" transform="rotate(-8 2500 2302)" />

      {/* Monitor (its screen is the live HTML laid over this frame). */}
      <rect x={3140} y={1950} width={120} height={330} fill="#1d1d20" />
      <polygon points="2960,2330 3440,2330 3390,2280 3010,2280" fill="#18181b" />
      <rect x={2440} y={960} width={1520} height={990} rx={22} fill="#09090a" stroke="#2b2b2e" strokeWidth={6} />
      <circle cx={3200} cy={1926} r={8} fill="#3a3a3e" />

      {/* Keyboard, mouse, mug. */}
      <polygon points="2760,2300 3640,2300 3690,2356 2710,2356" fill="#1b1b1e" />
      {[2312, 2326, 2340].map((y) => (
        <rect key={y} x={2780} y={y} width={840} height={6} fill="#2e2e33" />
      ))}
      <ellipse cx={3860} cy={2334} rx={46} ry={22} fill="#1b1b1e" />
      <rect x={4060} y={2150} width={160} height={170} rx={16} fill="#e7dfcd" />
      <path d="M4220 2190 C4290 2190 4290 2280 4220 2280" stroke="#e7dfcd" strokeWidth={22} fill="none" />
      <text x={4140} y={2250} textAnchor="middle" style={{ fontFamily: 'var(--font-display), Georgia, serif' }} fontWeight={600} fontSize={44} fill="#7a2131">
        CFA
      </text>

      {/* Desk lamp. */}
      <ellipse cx={5020} cy={2300} rx={150} ry={34} fill="#1c1a16" />
      <ellipse cx={5020} cy={2292} rx={150} ry={26} fill="none" stroke="#c9a45c" strokeWidth={6} />
      <path d="M5020 2290 L5270 1760 L4840 1600" stroke="#c9a45c" strokeWidth={24} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <circle cx={5270} cy={1760} r={26} fill="#a8873f" />
      <polygon points="4660,1560 4900,1500 4980,1620 4720,1700" fill="#c9a45c" />
      <polygon points="4720,1700 4980,1620 4950,1640 4740,1716" fill="#f8e2a8" />

      {/* The empty chair, in the foreground. */}
      <path d="M2640 4200 V2930 C2640 2760 2800 2680 3200 2680 C3600 2680 3760 2760 3760 2930 V4200 Z" fill="#090807" />
      <path d="M2700 4200 V2950 C2700 2800 2840 2740 3200 2740 C3560 2740 3700 2800 3700 2950 V4200" stroke="#25201a" strokeWidth={8} fill="none" />
    </svg>
  );
}
