'use client';

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

interface Layer {
  key: string;
  name: string;
  tool: string;
  file: string;
  summary: string;
  code: string;
}

/** One feature — "add a task" — at each layer of the stack, in the code a student writes. */
const LAYERS: Layer[] = [
  {
    key: 'browser',
    name: 'Browser',
    tool: 'React',
    file: 'src/TaskForm.jsx',
    summary: 'A form keeps its own state and sends the new task to the server with fetch().',
    code: `function TaskForm({ onAdd }) {
  const [title, setTitle] = useState('');

  async function submit(event) {
    event.preventDefault();
    const res = await fetch('/api/tasks', {
      method: 'POST',
      body: JSON.stringify({ title }),
    });
    onAdd(await res.json());
  }

  return <form onSubmit={submit}>…</form>;
}`,
  },
  {
    key: 'api',
    name: 'API',
    tool: 'Node.js · Express',
    file: 'server/routes/tasks.js',
    summary: 'A route checks who is asking, validates the body and answers 201 Created.',
    code: `router.post('/tasks', requireUser, async (req, res) => {
  const { title } = taskSchema.parse(req.body);

  const task = await db.task.create({
    data: { title, userId: req.user.id },
  });

  res.status(201).json(task);
});`,
  },
  {
    key: 'database',
    name: 'Database',
    tool: 'PostgreSQL',
    file: 'db/schema.sql',
    summary: 'The table enforces the rules, so bad data never gets in, whoever sends it.',
    code: `CREATE TABLE tasks (
  id         serial PRIMARY KEY,
  user_id    int NOT NULL REFERENCES users (id),
  title      text NOT NULL CHECK (length(title) > 0),
  done       boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);`,
  },
  {
    key: 'deploy',
    name: 'Deploy',
    tool: 'Docker · CI',
    file: '.github/workflows/deploy.yml',
    summary: 'Every push to main is tested, built into an image and shipped to a live URL.',
    code: `on:
  push:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm ci && npm test
      - run: docker build -t task-board . && ./deploy.sh`,
  },
];

const KEYWORDS =
  /('[^']*'|"[^"]*"|\b(?:const|async|await|function|return|CREATE|TABLE|PRIMARY|KEY|NOT|NULL|REFERENCES|DEFAULT|CHECK|on|jobs|steps|uses|run|runs-on)\b)/g;

/** Just enough colour to read code at a glance: strings and keywords. */
function highlight(code: string): ReactNode[] {
  return code.split(KEYWORDS).map((part, i) => {
    if (i % 2 === 0) return part;
    const isString = part.startsWith("'") || part.startsWith('"');
    return (
      <span key={i} className={isString ? 'text-[#a9d4a0]' : 'text-accent'}>
        {part}
      </span>
    );
  });
}

/**
 * Homepage section 01: one feature followed through every layer of the stack. Choosing a layer
 * shows the code for it; there is no scroll-driven animation, so the section reads the same on
 * every screen and for every visitor.
 */
export function WorkedCase({ intro }: { intro: ReactNode }) {
  const [active, setActive] = useState(0);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const id = useId();
  const layer = LAYERS[active]!;

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = LAYERS.length - 1;
    const next =
      event.key === 'ArrowDown' || event.key === 'ArrowRight'
        ? index === last ? 0 : index + 1
        : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
          ? index === 0 ? last : index - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  };

  return (
    <section id="case" aria-labelledby="case-title" className="border-t border-rule bg-canvas">
      <div className="mx-auto grid w-full max-w-page gap-10 px-4 py-20 md:px-8 md:py-28 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-16">
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-4">
            <p className="eyebrow flex items-center gap-3">
              <span className="text-accent-ink">01</span>
              <span aria-hidden className="h-px w-8 bg-rule-strong" />
              <span>Across the stack</span>
            </p>
            <h2
              id="case-title"
              className="font-serif text-4xl font-medium leading-[1.02] md:text-[3.25rem]"
            >
              One feature, every layer
            </h2>
            <div className="max-w-md text-ink-muted">{intro}</div>
          </div>

          <div
            role="tablist"
            aria-label="Layers of the stack"
            aria-orientation="vertical"
            className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-1 lg:gap-0 lg:border-t lg:border-rule"
          >
            {LAYERS.map((l, i) => {
              const selected = i === active;
              return (
                <button
                  key={l.key}
                  ref={(el) => {
                    tabs.current[i] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`${id}-tab-${l.key}`}
                  aria-selected={selected}
                  aria-controls={`${id}-panel`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActive(i)}
                  onKeyDown={(e) => onKeyDown(e, i)}
                  className={`group flex items-baseline gap-4 rounded-sm border px-3 py-3 text-left transition-colors duration-150 lg:rounded-none lg:border-0 lg:border-b lg:border-rule lg:px-0 lg:py-4 ${selected ? 'border-primary bg-surface lg:bg-transparent' : 'border-rule hover:bg-surface lg:hover:bg-transparent'}`}
                >
                  <span
                    className={`font-mono text-xs ${selected ? 'text-primary' : 'text-ink-subtle'}`}
                  >
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span
                        className={`font-serif text-xl font-semibold leading-tight lg:text-2xl ${selected ? 'text-ink' : 'text-ink-muted group-hover:text-ink'}`}
                      >
                        {l.name}
                      </span>
                      <span className="hidden font-mono text-[0.7rem] uppercase tracking-caps text-ink-subtle lg:inline">
                        {l.tool}
                      </span>
                    </span>
                    <span
                      className={`text-[0.95rem] text-ink-muted ${selected ? 'hidden lg:block' : 'hidden'}`}
                    >
                      {l.summary}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <figure
          id={`${id}-panel`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${layer.key}`}
          className="flex min-w-0 flex-col self-center overflow-hidden rounded-md border border-rule-strong bg-surface text-ink-inverse shadow-[0_40px_80px_-50px_rgb(0_0_0/0.9)]"
        >
          <figcaption className="flex items-center justify-between gap-4 border-b border-rule-strong bg-sunken px-5 py-3">
            <span className="truncate font-mono text-xs text-ink-inverse/80">{layer.file}</span>
            <span className="shrink-0 font-mono text-[0.65rem] uppercase tracking-caps text-accent">
              {layer.tool}
            </span>
          </figcaption>
          <pre
            key={layer.key}
            className="min-h-[19rem] overflow-x-auto px-5 py-5 font-mono text-[0.8rem] leading-relaxed text-ink-inverse/90 motion-safe:animate-fade-in md:text-[0.85rem]"
          >
            <code>{highlight(layer.code)}</code>
          </pre>
          <p className="border-t border-rule-strong px-5 py-3.5 text-sm text-ink-muted lg:hidden">
            {layer.summary}
          </p>
        </figure>
      </div>
    </section>
  );
}
