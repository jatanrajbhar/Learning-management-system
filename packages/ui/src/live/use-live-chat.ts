'use client';

/**
 * Live-class chat client shared by LEARN (students) and ADMIN (staff). The page fetches a
 * one-time ticket through its own /api proxy (cookie session), then connects to the API's
 * Socket.IO namespace. Every rule is enforced by the server; this hook only reflects it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { api, ApiRequestError } from '../api/client';

export interface LiveChatMessage {
  id: string;
  body: string;
  createdAt: string;
  pinned: boolean;
  author: {
    name: string;
    role: 'student' | 'faculty' | 'admin';
    badge: string | null;
    userId: string | null;
  };
}

export interface LiveChatState {
  status: 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED';
  chatLocked: boolean;
  slowModeSeconds: number;
}

interface InitPayload {
  state: LiveChatState;
  messages: LiveChatMessage[];
  pinned: LiveChatMessage | null;
  me: { canModerate: boolean; muted: 'SESSION' | 'PERMANENT' | null };
}

const MAX_MESSAGES = 300;

export function useLiveChat(options: { apiUrl: string; ticketPath: string; enabled?: boolean }) {
  const { apiUrl, ticketPath, enabled = true } = options;
  const [connected, setConnected] = useState(false);
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [pinned, setPinned] = useState<LiveChatMessage | null>(null);
  const [state, setState] = useState<LiveChatState | null>(null);
  const [muted, setMuted] = useState<'SESSION' | 'PERMANENT' | null>(null);
  const [removed, setRemoved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    if (!enabled) return;
    // Local to this run of the effect. A shared ref is not enough: React (StrictMode in dev, or a
    // quick change of ticketPath) can clean up and start the effect again while the first run is
    // still awaiting its ticket; with a shared flag the stale run would open a second socket and
    // every message would arrive twice.
    let stopped = false;
    let socket: Socket | null = null;
    let attempts = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const open = async () => {
      let ticket: string;
      try {
        ticket = (await api<{ ticket: string }>(ticketPath, { body: {} })).ticket;
      } catch (e) {
        const code = e instanceof ApiRequestError ? e.body.code : null;
        if (code === 'removed')
          setRemoved(e instanceof ApiRequestError ? e.body.message : 'Removed.');
        else
          setError(e instanceof ApiRequestError ? e.body.message : 'The chat could not connect.');
        return;
      }
      if (stopped) return;
      // A reconnect replaces the previous socket of this run; never keep two open.
      socket?.removeAllListeners();
      socket?.disconnect();
      socket = io(`${apiUrl}/live`, {
        auth: { ticket },
        transports: ['websocket', 'polling'],
        reconnection: false,
      });
      socketRef.current = socket;
      socket.on('init', (p: InitPayload) => {
        attempts = 0;
        setConnected(true);
        setError(null);
        setState(p.state);
        setMessages(p.messages);
        setPinned(p.pinned);
        setMuted(p.me.muted);
      });
      socket.on('message:new', (m: LiveChatMessage) =>
        // Ignore a message already shown (e.g. delivered again just after a reconnect's init).
        setMessages((list) =>
          list.some((x) => x.id === m.id) ? list : [...list, m].slice(-MAX_MESSAGES),
        ),
      );
      socket.on('message:deleted', ({ id }: { id: string }) => {
        setMessages((list) => list.filter((m) => m.id !== id));
        setPinned((p) => (p?.id === id ? null : p));
      });
      socket.on('message:pinned', (m: LiveChatMessage | null) => setPinned(m));
      socket.on('state', (s: LiveChatState) => setState(s));
      socket.on('you:muted', (p: { scope: 'SESSION' | 'PERMANENT' }) => setMuted(p.scope));
      socket.on('you:unmuted', () => setMuted(null));
      socket.on('you:removed', (p: { message: string }) => {
        stopped = true;
        setRemoved(p.message);
      });
      socket.on('chat:error', (p: { code: string; message: string }) => {
        if (p.code === 'removed') {
          stopped = true;
          setRemoved(p.message);
        } else setError(p.message);
      });
      socket.on('disconnect', () => {
        setConnected(false);
        // Reconnect with a fresh ticket (network drop, API restart), backing off up to 30 s.
        if (!stopped && attempts < 8) {
          attempts++;
          retry = setTimeout(() => void open(), Math.min(30_000, 1000 * 2 ** attempts));
        }
      });
    };
    void open();
    return () => {
      stopped = true;
      if (retry) clearTimeout(retry);
      // Close this run's own socket (socketRef may already point at a newer run's socket).
      socket?.removeAllListeners();
      socket?.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [apiUrl, ticketPath, enabled]);

  /** Resolves to null when sent, or the server's reason when refused. */
  const send = useCallback(async (body: string): Promise<string | null> => {
    const socket = socketRef.current;
    if (!socket?.connected) return 'The chat is reconnecting. Try again in a moment.';
    try {
      const ack = (await socket.timeout(8000).emitWithAck('message:send', { body })) as {
        ok: boolean;
        code?: string;
        message?: string;
      };
      if (ack.ok) return null;
      if (ack.code === 'muted') setMuted((m) => m ?? 'SESSION');
      return ack.message ?? 'The message was not sent.';
    } catch {
      return 'The message was not sent. Check your connection.';
    }
  }, []);

  return { connected, messages, pinned, state, muted, removed, error, send };
}
