'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Badge } from '../components/badge';
import { Button } from '../components/button';
import { cn } from '../lib/cn';
import type { LiveChatMessage, useLiveChat } from './use-live-chat';

const MAX = 500;
const time = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));

/**
 * Chat beside the live player (SPEC §2.9). The same panel serves students and moderators;
 * ADMIN passes `messageActions` for delete, pin, mute and remove.
 */
export function LiveChatPanel({
  chat,
  canWrite,
  closedReason,
  messageActions,
  toolbar,
  className,
}: {
  chat: ReturnType<typeof useLiveChat>;
  /** False before the class starts or after it ends (students). */
  canWrite: boolean;
  closedReason?: string;
  messageActions?: (m: LiveChatMessage) => ReactNode;
  toolbar?: ReactNode;
  className?: string;
}) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const stickToBottom = useRef(true);
  const moderator = Boolean(messageActions);

  useEffect(() => {
    const list = listRef.current;
    if (list && stickToBottom.current) list.scrollTop = list.scrollHeight;
  }, [chat.messages]);

  const blocked = chat.removed
    ? chat.removed
    : chat.muted && !moderator
      ? 'You have been muted by the moderator.'
      : chat.state?.chatLocked && !moderator
        ? 'The moderator has paused the chat.'
        : !canWrite
          ? (closedReason ?? 'The chat opens when the class starts.')
          : null;

  const submit = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setProblem(null);
    const refused = await chat.send(body);
    setSending(false);
    if (refused) setProblem(refused);
    else setDraft('');
  };

  return (
    <section
      aria-label="Live chat"
      className={cn('flex min-h-0 flex-col border border-rule bg-surface', className)}
    >
      <div className="flex items-center justify-between gap-2 border-b border-rule px-3 py-2">
        <h2 className="font-sans text-sm font-semibold">Chat</h2>
        <span className="text-xs text-ink-subtle">
          {chat.connected
            ? chat.state?.slowModeSeconds
              ? `Slow mode · ${chat.state.slowModeSeconds} s`
              : 'Connected'
            : 'Connecting…'}
        </span>
      </div>
      {toolbar ? <div className="border-b border-rule px-3 py-2">{toolbar}</div> : null}
      {chat.pinned ? (
        <div className="border-b border-rule bg-sunken px-3 py-2 text-sm">
          <span className="eyebrow mr-2">Pinned</span>
          <span className="font-medium">{chat.pinned.author.name}:</span> {chat.pinned.body}
        </div>
      ) : null}
      <ol
        ref={listRef}
        aria-live="polite"
        aria-relevant="additions"
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 py-3"
        onScroll={(e) => {
          const el = e.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {chat.messages.length === 0 ? (
          <li className="text-sm text-ink-subtle">No messages yet.</li>
        ) : (
          chat.messages.map((m) => (
            <li key={m.id} className="group flex flex-col gap-0.5 text-sm">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className={cn('font-medium', m.author.role !== 'student' && 'text-primary')}>
                  {m.author.name}
                </span>
                {m.author.badge ? <Badge tone="primary">{m.author.badge}</Badge> : null}
                <span className="figures text-xs text-ink-subtle">{time(m.createdAt)}</span>
                {messageActions ? (
                  <span className="ml-auto flex gap-1">{messageActions(m)}</span>
                ) : null}
              </span>
              <span className="break-words whitespace-pre-wrap">{m.body}</span>
            </li>
          ))
        )}
      </ol>
      <div className="border-t border-rule p-3">
        {chat.error ? <p className="mb-2 text-xs text-error">{chat.error}</p> : null}
        {blocked ? (
          <p className="text-sm text-ink-muted" role="status">
            {blocked}
          </p>
        ) : (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <label htmlFor="chat-message" className="sr-only">
              Message
            </label>
            <textarea
              id="chat-message"
              rows={2}
              maxLength={MAX}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void submit();
                }
              }}
              placeholder={moderator ? 'Message the class' : 'Ask a question'}
              className="w-full resize-none rounded-sm border border-rule-strong bg-surface px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-primary"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="figures text-xs text-ink-subtle">
                {draft.length}/{MAX}
              </span>
              <Button
                type="submit"
                size="sm"
                loading={sending}
                disabled={!draft.trim() || !chat.connected}
              >
                Send
              </Button>
            </div>
            {problem ? (
              <p className="text-xs text-error" role="alert">
                {problem}
              </p>
            ) : null}
          </form>
        )}
      </div>
    </section>
  );
}
