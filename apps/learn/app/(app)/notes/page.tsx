import { EmptyState, PageHeader } from '@codeforge/ui';
import type { Metadata } from 'next';
import { serverJson } from '@/lib/server-api';
import { NotesBrowser, type NoteRow } from './notes-browser';

export const metadata: Metadata = { title: 'My notes' };

/** LEARN "My notes": every note the student has taken, grouped by lecture. */
export default async function NotesPage() {
  const data = await serverJson<{ notes: NoteRow[] }>('/learn/notes');
  const notes = data?.notes ?? [];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Study tools"
        title="My notes"
        description="Everything you have written down while studying. Notes are private to you. Add them from any lecture."
      />
      {notes.length === 0 ? (
        <EmptyState
          eyebrow="Notes"
          title="No notes yet"
          description="Open a lecture and use the notes box under the video. Notes you add appear here, grouped by lecture."
        />
      ) : (
        <NotesBrowser initial={notes} />
      )}
    </div>
  );
}
