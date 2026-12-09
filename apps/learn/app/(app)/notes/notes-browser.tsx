'use client';

import { Input } from '@codeforge/ui';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { NoteCard } from '@/components/note-card';

export interface NoteRow {
  id: string;
  body: string;
  positionSec: number | null;
  updatedAt: string;
  lecture: { id: string; label: string; title: string; courseSlug: string; courseTitle: string };
}

/** Notes grouped by lecture, with a search box. Editing and deleting happen in place. */
export function NotesBrowser({ initial }: { initial: NoteRow[] }) {
  const [notes, setNotes] = useState(initial);
  const [q, setQ] = useState('');

  const groups = useMemo(() => {
    const term = q.trim().toLowerCase();
    const shown = term
      ? notes.filter((n) => `${n.body} ${n.lecture.title}`.toLowerCase().includes(term))
      : notes;
    const byLecture = new Map<string, NoteRow[]>();
    for (const n of shown) byLecture.set(n.lecture.id, [...(byLecture.get(n.lecture.id) ?? []), n]);
    return [...byLecture.values()].map((rows) =>
      rows.sort((a, b) => (a.positionSec ?? Infinity) - (b.positionSec ?? Infinity)),
    );
  }, [notes, q]);

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Input
        type="search"
        aria-label="Search your notes"
        placeholder="Search your notes"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {groups.length === 0 ? (
        <p className="text-sm text-ink-muted">No notes match that search.</p>
      ) : (
        groups.map((rows) => {
          const { lecture } = rows[0]!;
          return (
            <section key={lecture.id} className="flex flex-col gap-3" aria-label={lecture.title}>
              <h2 className="font-sans text-sm font-semibold">
                <Link
                  href={`/courses/${lecture.courseSlug}/${lecture.id}`}
                  className="hover:text-primary"
                >
                  <span className="figures mr-2 text-ink-subtle">{lecture.label}</span>
                  {lecture.title}
                </Link>
                <span className="ml-2 text-xs font-normal text-ink-subtle">
                  {lecture.courseTitle}
                </span>
              </h2>
              <ul className="flex flex-col gap-2">
                {rows.map((n) => (
                  <NoteCard
                    key={n.id}
                    note={n}
                    onChange={(next) =>
                      setNotes((all) =>
                        all.flatMap((x) => (x.id !== n.id ? [x] : next ? [{ ...x, ...next }] : [])),
                      )
                    }
                  />
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
