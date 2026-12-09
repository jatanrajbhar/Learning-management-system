'use client';

/**
 * The homepage's scroll-staggered lists. `motion.*` must be used from inside a file marked
 * 'use client' — accessed from a Server Component (as app/page.tsx is, so it can fetch data) it
 * throws. Each container drives its own reveal with useRevealed rather than plain `whileInView`,
 * so a list never stays invisible when the page lands already scrolled past it — see
 * use-revealed.ts.
 */
import { motion, useRevealed } from '@codeforge/ui/motion';
import { CirclePlay, LockKeyhole, Radio } from 'lucide-react';
import { useRef } from 'react';

const EASE = [0.22, 1, 0.36, 1] as const;
const STAGGER_LIST = { hidden: {}, show: { transition: { staggerChildren: 0.09 } } };
const STAGGER_ITEM = {
  hidden: { opacity: 0, y: 22 },
  show: { opacity: 1, y: 0, transition: { duration: 0.65, ease: EASE } },
};

const pad = (n: number) => String(n).padStart(2, '0');

/** "Who it is for": one large row per reader, set like an index. */
export function AudienceRows({ rows }: { rows: { who: string; use: string }[] }) {
  const ref = useRef<HTMLUListElement>(null);
  const revealed = useRevealed(ref, { amount: 0.15 });
  return (
    <motion.ul
      ref={ref}
      className="border-t border-ink/80"
      initial="hidden"
      animate={revealed ? 'show' : 'hidden'}
      variants={STAGGER_LIST}
    >
      {rows.map((row, i) => (
        <motion.li
          key={row.who}
          variants={STAGGER_ITEM}
          className="group grid gap-2 border-b border-rule py-6 md:grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1fr)] md:items-baseline md:gap-8 md:py-8"
        >
          <span className="font-mono text-xs text-accent-ink">{pad(i + 1)}</span>
          <span className="font-serif text-[2rem] font-medium leading-none text-ink transition-[color,transform] duration-300 group-hover:translate-x-1.5 group-hover:text-primary md:text-[2.75rem]">
            {row.who}
          </span>
          <span className="max-w-md text-ink-muted">{row.use}</span>
        </motion.li>
      ))}
    </motion.ul>
  );
}

const STEPS = [
  {
    title: 'Watch',
    text: 'Recorded sub-chapters, in order. Go back over anything; no skipping ahead.',
  },
  {
    title: 'Test',
    text: 'Three questions drawn from six after each lecture. Two correct opens the next one.',
  },
  {
    title: 'Progress',
    text: 'Your dashboard follows each chapter, your scores and the next live class.',
  },
  {
    title: 'Certificate',
    text: 'Numbered, with a QR code anyone can check on this site.',
  },
];

const FORMAT = [
  {
    icon: CirclePlay,
    term: 'Recorded lectures',
    detail: 'The core of the course, watched whenever suits you within your access period.',
  },
  {
    icon: Radio,
    term: 'Live classes',
    detail:
      'Faculty take questions, review code and cover new releases in the ecosystem; each is recorded and added to the course.',
  },
  {
    icon: LockKeyhole,
    term: 'Protected content',
    detail: 'Videos stream with DRM and carry your name as a watermark; they cannot be downloaded.',
  },
];

/** The method, on the dark band: four steps joined by a rule that draws itself in. */
export function MethodSteps() {
  const ref = useRef<HTMLOListElement>(null);
  const revealed = useRevealed(ref);
  return (
    <div className="flex flex-col gap-16">
      <motion.ol
        ref={ref}
        className="relative grid gap-10 md:grid-cols-4 md:gap-8"
        initial="hidden"
        animate={revealed ? 'show' : 'hidden'}
        variants={STAGGER_LIST}
      >
        <motion.span
          aria-hidden
          variants={{
            hidden: { scaleX: 0 },
            show: { scaleX: 1, transition: { duration: 1.1, ease: EASE } },
          }}
          className="absolute left-0 right-0 top-[2.1rem] hidden h-px origin-left bg-accent/50 md:block"
        />
        {STEPS.map((step, i) => (
          <motion.li key={step.title} variants={STAGGER_ITEM} className="relative flex flex-col gap-4">
            <span className="relative z-10 flex size-[4.25rem] items-center justify-center rounded-full border border-accent/60 bg-deep font-serif text-3xl italic text-accent">
              {i + 1}
            </span>
            <span className="font-serif text-3xl font-medium text-ink-inverse">{step.title}</span>
            <span className="max-w-[16rem] text-ink-inverse/70">{step.text}</span>
          </motion.li>
        ))}
      </motion.ol>

      <dl className="grid gap-px border-y border-ink-inverse/10 bg-ink-inverse/10 md:grid-cols-3">
        {FORMAT.map(({ icon: Icon, term, detail }) => (
          <div key={term} className="flex flex-col gap-3 bg-deep py-8 md:px-8 md:first:pl-0">
            <Icon size={22} strokeWidth={1.25} aria-hidden className="text-accent" />
            <dt className="font-serif text-2xl font-medium text-ink-inverse">{term}</dt>
            <dd className="text-sm text-ink-inverse/70">{detail}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The curriculum as a book's contents page: chapter, title, dotted leader, lectures. */
export function ContentsList({
  chapters,
  planned,
}: {
  chapters: { position: number; title: string; lectures: number }[];
  planned: string[];
}) {
  const ref = useRef<HTMLOListElement>(null);
  const revealed = useRevealed(ref, { amount: 0.1 });
  return (
    <motion.ol
      ref={ref}
      className="flex flex-col border-t border-ink/80"
      initial="hidden"
      animate={revealed ? 'show' : 'hidden'}
      variants={{ hidden: {}, show: { transition: { staggerChildren: 0.05 } } }}
    >
      {chapters.map((c) => (
        <motion.li
          key={c.position}
          variants={STAGGER_ITEM}
          className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-baseline gap-4 border-b border-rule py-5 md:grid-cols-[5rem_minmax(0,1fr)_auto]"
        >
          <span className="font-mono text-sm text-accent-ink">{pad(c.position)}</span>
          <span className="flex items-baseline gap-4">
            <span className="font-serif text-2xl font-medium leading-tight text-ink md:text-[1.9rem]">
              {c.title}
            </span>
            <span aria-hidden className="hidden flex-1 border-b border-dotted border-rule-strong sm:block" />
          </span>
          <span className="font-mono text-xs text-ink-muted md:text-sm">{c.lectures} lectures</span>
        </motion.li>
      ))}
      {planned.map((title, i) => (
        <motion.li
          key={title}
          variants={STAGGER_ITEM}
          className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-baseline gap-4 border-b border-rule py-5 md:grid-cols-[5rem_minmax(0,1fr)_auto]"
        >
          <span className="font-mono text-sm text-ink-subtle">{pad(chapters.length + i + 1)}</span>
          <span className="flex items-baseline gap-4">
            <span className="font-serif text-2xl font-medium italic leading-tight text-ink-subtle md:text-[1.9rem]">
              {title}
            </span>
            <span aria-hidden className="hidden flex-1 border-b border-dotted border-rule sm:block" />
          </span>
          <span className="font-mono text-xs text-ink-subtle md:text-sm">In preparation</span>
        </motion.li>
      ))}
    </motion.ol>
  );
}

/** "By the end of the full course": numbered outcomes, two to a row. */
export function OutcomesList({ items }: { items: string[] }) {
  const ref = useRef<HTMLOListElement>(null);
  const revealed = useRevealed(ref, { amount: 0.15 });
  return (
    <motion.ol
      ref={ref}
      className="grid gap-x-12 md:grid-cols-2"
      initial="hidden"
      animate={revealed ? 'show' : 'hidden'}
      variants={STAGGER_LIST}
    >
      {items.map((text, i) => (
        <motion.li
          key={text}
          variants={STAGGER_ITEM}
          className="grid grid-cols-[3rem_minmax(0,1fr)] gap-3 border-t border-rule py-6"
        >
          <span className="font-serif text-3xl italic leading-none text-accent-ink">{i + 1}.</span>
          <span className="text-lg leading-snug text-ink">{text}</span>
        </motion.li>
      ))}
    </motion.ol>
  );
}
