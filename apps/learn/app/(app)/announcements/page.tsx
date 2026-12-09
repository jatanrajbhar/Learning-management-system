import { EmptyState, PageHeader, Panel, PanelList } from '@codeforge/ui';
import type { Metadata } from 'next';
import { longDate } from '@/lib/billing';
import { serverJson } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Announcements' };

interface Announcement {
  id: string;
  title: string;
  body: string;
  publishedAt: string;
  courseTitle: string | null;
}

/** LEARN "Announcements": everything the academy has told its students, newest first. */
export default async function AnnouncementsPage() {
  const data = await serverJson<{ announcements: Announcement[] }>('/learn/announcements');
  const items = data?.announcements ?? [];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Study tools"
        title="Announcements"
        description="News from the academy: new lectures, live classes and changes to your courses."
      />
      {items.length === 0 ? (
        <EmptyState
          eyebrow="Announcements"
          title="Nothing new"
          description="When the academy has news for you, it will appear here."
        />
      ) : (
        <Panel flush className="max-w-3xl">
          <PanelList>
            {items.map((a) => (
              <li key={a.id} className="flex flex-col gap-1.5 px-5 py-5">
                <p className="flex flex-wrap items-center gap-x-3 text-xs text-ink-subtle">
                  <time dateTime={a.publishedAt}>{longDate(a.publishedAt)}</time>
                  {a.courseTitle ? <span>· {a.courseTitle}</span> : <span>· All students</span>}
                </p>
                <h2 className="font-sans text-base font-semibold">{a.title}</h2>
                <p className="whitespace-pre-line text-sm text-ink-muted">{a.body}</p>
              </li>
            ))}
          </PanelList>
        </Panel>
      )}
    </div>
  );
}
