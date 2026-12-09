'use client';

import { Alert, Button, Textarea, toast } from '@codeforge/ui';
import { api, ApiRequestError } from '@codeforge/ui/api';
import { formatTimestamp, NOTE_MAX_LENGTH } from '@codeforge/validation';
import { Pencil, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';

export interface NoteData {
  id: string;
  body: string;
  positionSec: number | null;
  updatedAt: string;
}

/** One saved note: read, edit in place, or delete. `onChange` runs after the server has agreed. */
export function NoteCard({
  note,
  heading,
  onChange,
}: {
  note: NoteData;
  /** Shown above the text, e.g. the lecture this note belongs to. */
  heading?: ReactNode;
  onChange: (next: NoteData | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const message = (e: unknown) =>
    e instanceof ApiRequestError ? e.body.message : 'Something went wrong. Please try again.';

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api(`/learn/notes/${note.id}`, { method: 'PATCH', body: { body: draft } });
      onChange({ ...note, body: draft.trim(), updatedAt: new Date().toISOString() });
      setEditing(false);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm('Delete this note? This cannot be undone.')) return;
    setBusy(true);
    try {
      await api(`/learn/notes/${note.id}`, { method: 'DELETE' });
      onChange(null);
    } catch (e) {
      toast({ tone: 'error', title: message(e) });
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-2 rounded-md border border-rule bg-surface px-4 py-3">
      {heading || note.positionSec !== null ? (
        <p className="flex flex-wrap items-center gap-x-3 text-xs text-ink-subtle">
          {note.positionSec !== null ? (
            <span className="figures rounded-sm bg-accent-tint px-1.5 py-0.5 text-accent-ink">
              at {formatTimestamp(note.positionSec)}
            </span>
          ) : null}
          {heading}
        </p>
      ) : null}

      {editing ? (
        <div className="flex flex-col gap-2">
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Textarea
            aria-label="Edit note"
            rows={4}
            maxLength={NOTE_MAX_LENGTH}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <div className="flex gap-2">
            <Button size="sm" loading={busy} onClick={save} disabled={!draft.trim()}>
              Save
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setEditing(false);
                setDraft(note.body);
                setError(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <>
          <p className="whitespace-pre-line text-sm text-ink">{note.body}</p>
          <div className="flex gap-1 self-end">
            <button
              type="button"
              onClick={() => setEditing(true)}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-sm px-2 py-1 text-xs text-ink-muted hover:bg-sunken hover:text-ink"
            >
              <Pencil size={13} strokeWidth={1.5} aria-hidden /> Edit
            </button>
            <button
              type="button"
              onClick={remove}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-sm px-2 py-1 text-xs text-ink-muted hover:bg-sunken hover:text-error"
            >
              <Trash2 size={13} strokeWidth={1.5} aria-hidden /> Delete
            </button>
          </div>
        </>
      )}
    </li>
  );
}
