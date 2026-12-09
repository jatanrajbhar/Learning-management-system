'use client';

import { Alert, Button } from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { LiveChatPanel, useLiveChat } from '@codeforge/ui/live';
import { CalendarPlus } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { LiveViewer } from '@/components/live-viewer';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export interface LiveClassView {
  id: string;
  title: string;
  description: string | null;
  status: 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED';
  scheduledStartAt: string;
  scheduledDurationMin: number;
  course: { slug: string; title: string };
  host: string;
  removed: boolean;
  recording: { subChapterId: string } | null;
}

const RANK: Record<LiveClassView['status'], number> = {
  SCHEDULED: 0,
  LIVE: 1,
  ENDED: 2,
  CANCELLED: 2,
};

const when = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));

function countdown(ms: number) {
  if (ms <= 0) return 'Starting shortly';
  const m = Math.floor(ms / 60_000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  return d
    ? `Starts in ${d} d ${h} h`
    : h
      ? `Starts in ${h} h ${m % 60} min`
      : `Starts in ${m % 60} min`;
}

/** The class page: countdown, then the live viewer and chat (SPEC §2.8–2.9). */
export function LiveRoom({ initial }: { initial: LiveClassView }) {
  const [view, setView] = useState(initial);
  const [removed, setRemoved] = useState<string | null>(
    initial.removed ? 'You were removed from this class by the moderator.' : null,
  );
  const [now, setNow] = useState(() => Date.now());
  const chat = useLiveChat({
    apiUrl: API_URL,
    ticketPath: `/learn/live/${view.id}/chat-ticket`,
    enabled: !removed && (view.status === 'LIVE' || view.status === 'SCHEDULED'),
  });
  // A class only moves forward (scheduled → live → ended or cancelled): take whichever source,
  // the chat or the page poll, has seen the later state.
  const status = [chat.state?.status, view.status].reduce<LiveClassView['status']>(
    (a, b) => (b && RANK[b] > RANK[a] ? b : a),
    'SCHEDULED',
  );

  // Before the start, check for "live" every 20 seconds; tick the countdown.
  useEffect(() => {
    if (status !== 'SCHEDULED') return;
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    const poll = setInterval(async () => {
      const next = await api<LiveClassView>(`/learn/live/${view.id}`).catch(() => null);
      if (next) setView(next);
    }, 20_000);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [status, view.id]);

  const shownRemoved = removed ?? chat.removed;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <Link href="/live" className="eyebrow hover:text-ink">
          Live classes · {view.course.title}
        </Link>
        <h1 className="text-2xl md:text-3xl">{view.title}</h1>
        <p className="text-sm text-ink-muted">
          {when(view.scheduledStartAt)} IST · {view.scheduledDurationMin} min · with {view.host}
        </p>
      </div>

      {shownRemoved ? (
        <Alert tone="error" title="You cannot rejoin this class">
          {shownRemoved} Other classes are not affected.
        </Alert>
      ) : status === 'CANCELLED' ? (
        <Alert tone="warning" title="This class has been cancelled">
          We will email you when it is rescheduled.
        </Alert>
      ) : status === 'ENDED' ? (
        <Alert tone="info" title="This class has ended">
          {view.recording ? (
            <>
              The recording is in the course:{' '}
              <Link
                className="underline"
                href={`/courses/${view.course.slug}/${view.recording.subChapterId}`}
              >
                watch it here
              </Link>
              .
            </>
          ) : (
            'If it was recorded, the recording will appear in the course once it has been processed.'
          )}
        </Alert>
      ) : null}

      {!shownRemoved && (status === 'LIVE' || status === 'SCHEDULED') ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="flex min-w-0 flex-col gap-4">
            {status === 'LIVE' ? (
              <LiveViewer classId={view.id} onRemoved={setRemoved} />
            ) : (
              <div className="flex aspect-video w-full flex-col items-center justify-center gap-4 rounded-sm bg-[#14171b] px-6 text-center text-white">
                <p className="font-mono text-2xl sm:text-3xl">
                  {countdown(new Date(view.scheduledStartAt).getTime() - now)}
                </p>
                <p className="max-w-sm text-sm text-white/70">
                  This page opens the class by itself when the presenter starts. You will receive
                  email reminders a day and 15 minutes before.
                </p>
              </div>
            )}
            {view.description ? (
              <p className="max-w-reading text-sm text-ink-muted">{view.description}</p>
            ) : null}
            {status === 'SCHEDULED' ? (
              <Button asChild variant="secondary" className="self-start">
                <a href={`/api/learn/live/${view.id}/calendar.ics`}>
                  <CalendarPlus size={16} strokeWidth={1.5} aria-hidden />
                  Add to calendar
                </a>
              </Button>
            ) : null}
          </div>
          <LiveChatPanel
            chat={chat}
            canWrite={status === 'LIVE'}
            closedReason="The chat opens when the class starts."
            className="h-[28rem] lg:h-auto lg:max-h-[36rem]"
          />
        </div>
      ) : null}
    </div>
  );
}
