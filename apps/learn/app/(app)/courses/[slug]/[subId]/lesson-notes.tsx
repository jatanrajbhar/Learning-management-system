'use client';

import { Alert, Button, Textarea } from '@codeforge/ui';
import { api, ApiRequestError } from '@codeforge/ui/api';
import { NOTE_MAX_LENGTH } from '@codeforge/validation';
import { NotebookPen } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { NoteCard, type NoteData } from '@/components/note-card';

/** Notes beside the lecture: jot something down at the current moment of the video. */
export function LessonNotes({
  subChapterId,
  positionRef,
}: {
  subChapterId: string;
  positionRef: { current: number };
}) {
  const [notes, setNotes] = useState<NoteData[] | null>(null);
  const [text, setText] = useState('');
  const [stamp, setStamp] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api<{ notes: NoteData[] }>(`/learn/notes?subChapterId=${subChapterId}`)
      .then((r) => live && setNotes(r.notes))
      .catch(() => live && setNotes([]));
    return () => {
      live = false;
    };
  }, [subChapterId]);

  async function add() {
    setBusy(true);
    setError(null);
    // Before playback starts the position is 0: pinning there would just point at the opening frame.
    const at = Math.floor(positionRef.current);
    const positionSec = stamp && at >= 1 ? at : undefined;
    try {
      const created = await api<NoteData>(`/learn/sub-chapters/${subChapterId}/notes`, {
        body: { body: text, positionSec },
      });
      setNotes((n) =>
        [...(n ?? []), created].sort((a, b) => (a.positionSec ?? Infinity) - (b.positionSec ?? Infinity)),
      );
      setText('');
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.body.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="notes-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="notes-title" className="flex items-center gap-2 font-sans text-sm font-semibold">
          <NotebookPen size={16} strokeWidth={1.5} aria-hidden /> Your notes on this lecture
        </h2>
        <Link href="/notes" className="text-xs text-primary underline underline-offset-4">
          All my notes
        </Link>
      </div>

      <div className="flex flex-col gap-3 rounded-md border border-rule bg-surface p-4">
        {error ? <Alert tone="error">{error}</Alert> : null}
        <Textarea
          aria-label="New note"
          rows={3}
          maxLength={NOTE_MAX_LENGTH}
          placeholder="Write something to remember…"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm text-ink-muted">
            <input
              type="checkbox"
              checked={stamp}
              onChange={(e) => setStamp(e.target.checked)}
              className="size-4 accent-[var(--color-primary)]"
            />
            Pin to the current moment in the video
          </label>
          <Button size="sm" onClick={add} loading={busy} disabled={!text.trim()}>
            Add note
          </Button>
        </div>
      </div>

      {notes === null ? (
        <p className="text-sm text-ink-subtle">Loading your notes…</p>
      ) : notes.length === 0 ? (
        <p className="text-sm text-ink-subtle">
          No notes yet. Notes are private: only you can see them.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {notes.map((n) => (
            <NoteCard
              key={n.id}
              note={n}
              onChange={(next) =>
                setNotes((all) => (all ?? []).flatMap((x) => (x.id !== n.id ? [x] : next ? [next] : [])))
              }
            />
          ))}
        </ul>
      )}
      <p className="sr-only" aria-live="polite">
        {notes ? `${notes.length} notes` : ''}
      </p>
    </section>
  );
}
