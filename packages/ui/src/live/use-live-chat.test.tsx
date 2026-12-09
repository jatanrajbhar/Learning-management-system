import { act, renderHook, waitFor } from '@testing-library/react';
import { StrictMode, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A stand-in for a Socket.IO client socket: records handlers so the test can play the server. */
class FakeSocket {
  handlers = new Map<string, ((payload: unknown) => void)[]>();
  disconnected = false;
  on(event: string, fn: (payload: unknown) => void) {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), fn]);
    return this;
  }
  removeAllListeners() {
    this.handlers.clear();
    return this;
  }
  disconnect() {
    this.disconnected = true;
    return this;
  }
  get connected() {
    return !this.disconnected;
  }
  /** Deliver a server event to this socket's listeners. */
  serverEmit(event: string, payload: unknown) {
    for (const fn of this.handlers.get(event) ?? []) fn(payload);
  }
}

const sockets: FakeSocket[] = [];

vi.mock('socket.io-client', () => ({
  io: vi.fn(() => {
    const s = new FakeSocket();
    sockets.push(s);
    return s;
  }),
}));

vi.mock('../api/client', () => ({
  ApiRequestError: class extends Error {},
  // The ticket arrives after a delay, so React's StrictMode cleanup/re-run happens first: the
  // window in which the old shared-flag version opened two sockets.
  api: vi.fn(() => new Promise((resolve) => setTimeout(() => resolve({ ticket: 't' }), 20))),
}));

const { useLiveChat } = await import('./use-live-chat');

const message = (id: string, body = 'hey') => ({
  id,
  body,
  createdAt: '2026-11-29T08:20:00.000Z',
  pinned: false,
  author: { name: 'Aditi R.', role: 'student' as const, badge: null, userId: 'u1' },
});

const init = {
  state: { status: 'LIVE', chatLocked: false, slowModeSeconds: 0 },
  messages: [],
  pinned: null,
  me: { canModerate: false, muted: null },
};

const strict = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>;

/** Play the server: send an event to every socket the hook has left open. */
const broadcast = (event: string, payload: unknown) =>
  act(() => {
    for (const s of sockets.filter((x) => !x.disconnected)) s.serverEmit(event, payload);
  });

describe('useLiveChat', () => {
  beforeEach(() => {
    sockets.length = 0;
  });
  afterEach(() => vi.clearAllMocks());

  it('keeps one connection when the effect re-runs before the first ticket arrives', async () => {
    // Cleanup + re-run while a ticket is pending: what Next.js dev (StrictMode) does on mount,
    // and what a change of class does. The stale run must not open a second socket.
    const { result, rerender } = renderHook(
      ({ path }: { path: string }) => useLiveChat({ apiUrl: 'http://api', ticketPath: path }),
      { wrapper: strict, initialProps: { path: '/learn/live/c1/chat-ticket' } },
    );
    rerender({ path: '/learn/live/c1/chat-ticket?again' });
    await waitFor(() => expect(sockets.length).toBeGreaterThan(0));
    // Let the stale run finish awaiting its ticket.
    await act(() => new Promise((r) => setTimeout(r, 60)));

    expect(sockets.filter((s) => !s.disconnected)).toHaveLength(1);

    broadcast('init', init);
    broadcast('message:new', message('m1'));
    expect(result.current.messages.map((m) => m.id)).toEqual(['m1']);
  });

  it('ignores a message it already shows', async () => {
    const { result } = renderHook(() =>
      useLiveChat({ apiUrl: 'http://api', ticketPath: '/learn/live/c1/chat-ticket' }),
    );
    await waitFor(() => expect(sockets.length).toBe(1));

    broadcast('init', { ...init, messages: [message('m1')] });
    broadcast('message:new', message('m1'));
    broadcast('message:new', message('m2', 'test'));
    expect(result.current.messages.map((m) => m.id)).toEqual(['m1', 'm2']);
  });

  it('closes its socket on unmount', async () => {
    const { unmount } = renderHook(() =>
      useLiveChat({ apiUrl: 'http://api', ticketPath: '/learn/live/c1/chat-ticket' }),
    );
    await waitFor(() => expect(sockets.length).toBe(1));
    unmount();
    expect(sockets[0]!.disconnected).toBe(true);
  });
});
