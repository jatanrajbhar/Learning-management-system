/**
 * An open programming reference — a developer's codex — hovering over a soft pool of lamplight,
 * its leaves turning one after another without end. Pure CSS animation (keyframes in
 * app/globals.css), so it costs no JavaScript per frame and stops under prefers-reduced-motion.
 * Decorative: the words on its pages are said properly elsewhere on the page.
 *
 * Sized in container units, so it keeps its proportions at any width it is given.
 */

const PAPER = 'bg-[#f1e9d8]';
const INK = 'text-[#2a241c]';
const FAINT = 'text-[#6a5f4f]';
const LINE = 'bg-[#d6cbb5]';
/** Syntax colours for the code on the pages, chosen to sit on the cream paper. */
const KW = 'text-claret';
const FN = 'text-[#2c5a7a]';
const STR = 'text-[#5a6b2e]';

const LEAVES = [
  { head: 'React Reference', title: 'useState(initial)', code: 'const [state, setState] = useState()', back: 'Replace state, never mutate it' },
  { head: 'React Reference', title: 'useMemo(fn, deps)', code: 'const total = useMemo(sum, [items])', back: 'Derive in render before you memoise' },
  { head: 'Node.js Reference', title: 'app.get(path, handler)', code: "app.get('/api/users', list)", back: 'Validate input, then return JSON' },
];

const LEAF_SECONDS = 5.4;
const delay = (i: number) => (i * LEAF_SECONDS) / LEAVES.length;

export function FloatingBook({ className = '' }: { className?: string }) {
  return (
    <div aria-hidden className={`@container relative select-none ${className}`}>
      {/* The pool of light the book hovers over. */}
      <div className="book-shadow absolute inset-x-[12%] -bottom-[7cqw] h-[9cqw] rounded-[50%] bg-[radial-gradient(closest-side,rgb(224_190_119/0.45),rgb(224_190_119/0.12)_55%,transparent)] [animation:book-shadow_6s_ease-in-out_infinite]" />

      <div className="[perspective:1600px]">
        <div className="book-float relative [transform-style:preserve-3d] [animation:book-float_6s_ease-in-out_infinite]">
          {/* Boards and the page block's edge. */}
          <div className="absolute -inset-x-[2.2cqw] -bottom-[2.4cqw] top-[1cqw] rounded-[0.8cqw] bg-claret shadow-[0_3cqw_6cqw_-2cqw_rgb(0_0_0/0.8)]" />
          <div className="absolute -inset-x-[0.9cqw] -bottom-[1.2cqw] top-[0.5cqw] rounded-[0.4cqw] bg-[#ddd2bb]" />
          <div className="absolute -inset-x-[0.35cqw] -bottom-[0.55cqw] top-[0.25cqw] rounded-[0.3cqw] bg-[#e8dfcb]" />

          <div className={`relative grid grid-cols-2 [transform-style:preserve-3d] ${INK}`}>
            {/* Left page: a hook's reference entry, its key line marked. */}
            <Page side="left">
              <RunningHead left="React Reference" right="Ch. 5" />
              <p className="font-serif text-[3.1cqw] font-semibold leading-tight">useEffect dependencies</p>
              <pre className={`whitespace-pre font-mono text-[1.75cqw] leading-[1.55] ${FAINT}`}>
                <span className={KW}>useEffect</span>(() =&gt; {'{'}
                {'\n  '}
                <span className={KW}>const</span> c = <span className={FN}>connect</span>(roomId);
                {'\n  '}
                <span className={KW}>return</span> () =&gt; c.<span className={FN}>close</span>();
                {'\n'}
                <span className={`bg-[linear-gradient(transparent_55%,rgb(201_164_92/0.6)_55%)] ${INK}`}>
                  {'}'}, [roomId]);
                </span>
              </pre>
              <Lines widths={[96, 88, 100, 72]} />
              <p className="font-serif text-[2.4cqw] italic text-claret">↖ every value it reads</p>
              <Folio n={214} />
            </Page>

            {/* Right page: a student's notes for the lecture. */}
            <Page side="right">
              <RunningHead left="Lecture 2.3" right="Notes" />
              <p className="font-serif text-[3.1cqw] font-semibold italic leading-tight">
                Effects — what to check
              </p>
              <ol className="flex flex-col gap-[1.6cqw]">
                {[
                  ['Deps', '[roomId]'],
                  ['Cleanup', 'return () => …'],
                  ['Stale state', 'setX(x => …)'],
                  ['Race', 'AbortController'],
                ].map(([term, source]) => (
                  <li key={term} className="flex items-baseline gap-[1.4cqw]">
                    <span className="font-serif text-[2.4cqw] text-claret">✓</span>
                    <span className="font-serif text-[2.5cqw] font-semibold">{term}</span>
                    <span className={`font-mono text-[1.6cqw] ${FAINT}`}>{source}</span>
                  </li>
                ))}
              </ol>
              <Lines widths={[90, 70]} />
              <Folio n={215} />
            </Page>

            {/* The turning leaves: each lifts off the right page, crosses the spine and settles. */}
            {LEAVES.map((leaf, i) => (
              <div
                key={leaf.title}
                className="book-leaf absolute inset-y-0 left-1/2 w-1/2 origin-left [transform-style:preserve-3d]"
                style={{
                  animation: `leaf-turn ${LEAF_SECONDS}s cubic-bezier(0.45,0,0.25,1) ${delay(i)}s infinite`,
                }}
              >
                <div
                  style={{ animation: `leaf-fade ${LEAF_SECONDS}s linear ${delay(i)}s infinite` }}
                  className={`book-leaf-face absolute inset-0 flex opacity-0 flex-col gap-[1.5cqw] rounded-r-[0.4cqw] px-[3.6cqw] py-[4cqw] backface-hidden ${PAPER}`}>
                  <Gutter side="right" />
                  <RunningHead left={leaf.head} right={`${216 + i * 2}`} />
                  <p className="font-mono text-[2.5cqw] font-semibold leading-tight">{leaf.title}</p>
                  <p className={`font-mono text-[1.6cqw] leading-snug ${STR}`}>{leaf.code}</p>
                  <Lines widths={[100, 94, 98, 86, 100, 64, 0, 92, 97]} />
                </div>
                <div
                  style={{ animation: `leaf-fade ${LEAF_SECONDS}s linear ${delay(i)}s infinite` }}
                  className={`book-leaf-face absolute inset-0 flex opacity-0 flex-col gap-[1.5cqw] rounded-l-[0.4cqw] px-[3.6cqw] py-[4cqw] backface-hidden [transform:rotateY(180deg)] ${PAPER}`}
                >
                  <Gutter side="left" />
                  <RunningHead left="Notes" right={`${217 + i * 2}`} />
                  <p className="font-serif text-[2.7cqw] italic leading-tight text-claret">{leaf.back}</p>
                  <Lines widths={[92, 100, 76, 0, 96, 88, 54]} />
                </div>
              </div>
            ))}
          </div>

          {/* Ribbon marker hanging from the head of the book. */}
          <span className="absolute left-[50.6%] top-[-1%] h-[110%] w-[2.2cqw] bg-accent [clip-path:polygon(0_0,100%_0,100%_100%,50%_calc(100%-1.4cqw),0_100%)] [transform:translateZ(1px)]" />
        </div>
      </div>
    </div>
  );
}

function Page({ side, children }: { side: 'left' | 'right'; children: React.ReactNode }) {
  return (
    <div
      className={`relative flex aspect-[4/5] flex-col gap-[1.5cqw] px-[3.6cqw] py-[4cqw] ${PAPER} ${side === 'left' ? 'rounded-l-[0.4cqw]' : 'rounded-r-[0.4cqw]'}`}
    >
      <Gutter side={side} />
      {children}
    </div>
  );
}

function RunningHead({ left, right }: { left: string; right: string }) {
  return (
    <div className={`flex justify-between font-mono text-[1.35cqw] uppercase tracking-[0.08em] ${FAINT}`}>
      <span>{left}</span>
      <span>{right}</span>
    </div>
  );
}

function Lines({ widths }: { widths: number[] }) {
  return (
    <div className="flex flex-col gap-[1.25cqw] pt-[0.6cqw]">
      {widths.map((w, i) => (
        <span key={i} className={`h-[0.5cqw] rounded-full ${w ? LINE : ''}`} style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}

function Folio({ n }: { n: number }) {
  return <span className={`mt-auto text-center font-mono text-[1.3cqw] ${FAINT}`}>{n}</span>;
}

/** The shading where a page curves into the spine. */
function Gutter({ side }: { side: 'left' | 'right' }) {
  return (
    <span
      className={`pointer-events-none absolute inset-y-0 w-[6cqw] ${side === 'left' ? 'right-0 bg-[linear-gradient(to_left,rgb(40_30_20/0.22),transparent)]' : 'left-0 bg-[linear-gradient(to_right,rgb(40_30_20/0.22),transparent)]'}`}
    />
  );
}
