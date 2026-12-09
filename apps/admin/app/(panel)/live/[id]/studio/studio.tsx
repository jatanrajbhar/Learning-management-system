'use client';

import { Alert, Button, Select } from '@codeforge/ui';
import { api, ApiRequestError } from '@codeforge/ui/api';
import { LiveChatPanel, useLiveChat, type LiveChatMessage } from '@codeforge/ui/live';
import { Mic, MicOff, MonitorUp, Video, VideoOff } from 'lucide-react';
import { createLocalTracks, Room, RoomEvent, Track, type LocalTrack } from 'livekit-client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ConfirmButton, StatusBadge } from '@/components/common';
import { useAction, useApi } from '@/lib/query';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

/** What went wrong when asking for the camera or microphone, in words the host can act on. */
function mediaError(e: unknown): string {
  if (!window.isSecureContext) {
    return 'The browser allows the camera and microphone only on a secure (https) address or on localhost.';
  }
  switch ((e as Error)?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera and microphone access is blocked for this site. Click the camera icon in the address bar (or the site settings beside the address), allow both, and press Start again.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera or microphone was found. Connect one and press Start again.';
    case 'NotReadableError':
    case 'AbortError':
      return 'The camera or microphone is in use by another application (for example a video call). Close it and press Start again.';
    default:
      return 'The camera and microphone could not be started. Press Start again.';
  }
}

interface ClassInfo {
  id: string;
  title: string;
  status: 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED';
  hostAdminId: string;
  recordingStatus: string;
}

/**
 * The Go Live studio (SPEC §3): the host publishes camera, microphone and screen; moderators
 * run the chat. Everything here is checked again by the API.
 */
export function Studio({ info, canRunStudio }: { info: ClassInfo; canRunStudio: boolean }) {
  const path = `/admin/live-classes/${info.id}`;
  const { data: live } = useApi<ClassInfo>(path);
  const c = live ?? info;
  const chat = useLiveChat({
    apiUrl: API_URL,
    ticketPath: `${path}/chat-ticket`,
    enabled: c.status !== 'CANCELLED',
  });
  const { data: stats } = useApi<{ viewersNow: number }>(
    c.status === 'LIVE' ? `${path}/analytics` : null,
    {
      refetchInterval: 15_000,
    },
  );

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Link href={`/live/${c.id}`} className="eyebrow hover:text-ink">
            ← Class details
          </Link>
          <StatusBadge status={c.status} />
          {c.status === 'LIVE' ? (
            <span className="figures text-sm text-ink-muted">
              {stats?.viewersNow ?? 0} watching
            </span>
          ) : null}
          {c.recordingStatus === 'RECORDING' ? <StatusBadge status="RECORDING" /> : null}
        </div>
        <h1 className="text-2xl">{c.title}</h1>
        {canRunStudio ? (
          <Broadcast c={c} path={path} />
        ) : (
          <Alert tone="info">
            You are moderating the chat. Only the host (or a Super Admin) can broadcast.
          </Alert>
        )}
      </div>
      <div className="flex flex-col gap-4">
        <LiveChatPanel
          chat={chat}
          canWrite={c.status === 'LIVE' || c.status === 'SCHEDULED'}
          closedReason="The chat is closed."
          className="h-[34rem]"
          toolbar={<ChatControls path={path} state={chat.state} />}
          messageActions={(m) => <MessageActions m={m} path={path} />}
        />
        <MutedStudents path={path} />
      </div>
    </div>
  );
}

function Broadcast({ c, path }: { c: ClassInfo; path: string }) {
  const [room, setRoom] = useState<Room | null>(null);
  const [devices, setDevices] = useState({ camera: false, mic: false, screen: false });
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const previewRef = useRef<HTMLVideoElement>(null);

  useEffect(() => () => void room?.disconnect(), [room]);

  const refreshPreview = (r: Room) => {
    const screen = r.localParticipant.getTrackPublication(Track.Source.ScreenShare)?.videoTrack;
    const camera = r.localParticipant.getTrackPublication(Track.Source.Camera)?.videoTrack;
    const track = screen ?? camera;
    if (previewRef.current) {
      if (track) track.attach(previewRef.current);
      else previewRef.current.srcObject = null;
    }
    setDevices({
      camera: r.localParticipant.isCameraEnabled,
      mic: r.localParticipant.isMicrophoneEnabled,
      screen: r.localParticipant.isScreenShareEnabled,
    });
  };

  // The browser keeps the Permissions-Policy of the page it first loaded. If the studio was
  // reached by client-side navigation (or back/forward) from a page that blocks the camera,
  // reload so the studio's own policy applies and the browser can ask for access.
  useEffect(() => {
    type Policy = { allowsFeature(feature: string): boolean };
    const doc = document as Document & { permissionsPolicy?: Policy; featurePolicy?: Policy };
    const policy = doc.permissionsPolicy ?? doc.featurePolicy;
    const key = 'codeforge-studio-policy-reload';
    try {
      if (policy && !policy.allowsFeature('camera')) {
        // Once only: if the studio's own response blocks the camera, a reload will not help.
        if (!sessionStorage.getItem(key)) {
          sessionStorage.setItem(key, '1');
          window.location.reload();
        }
      } else {
        sessionStorage.removeItem(key);
      }
    } catch {
      // Storage unavailable: skip the automatic reload; the error message explains the block.
    }
  }, []);

  const connect = async () => {
    setConnecting(true);
    setError(null);
    // 1. Ask for the camera and microphone first, so the browser's prompt appears at once and the
    //    host sees a preview even before the live server answers.
    let tracks: LocalTrack[];
    try {
      tracks = await createLocalTracks({ audio: true, video: true });
    } catch (e) {
      setError(mediaError(e));
      setConnecting(false);
      return;
    }
    if (previewRef.current) {
      tracks.find((t) => t.kind === Track.Kind.Video)?.attach(previewRef.current);
    }
    // 2. Connect to the live room and publish the tracks.
    const r = new Room({ dynacast: true });
    try {
      const { url, token } = await api<{ url: string; token: string }>(`${path}/studio-token`, {
        body: {},
      });
      r.on(RoomEvent.LocalTrackPublished, () => refreshPreview(r)).on(
        RoomEvent.LocalTrackUnpublished,
        () => refreshPreview(r),
      );
      await r.connect(url, token);
      for (const track of tracks) await r.localParticipant.publishTrack(track);
      setRoom(r);
      refreshPreview(r);
    } catch (e) {
      // Release the camera: nothing is broadcasting.
      for (const track of tracks) track.stop();
      if (previewRef.current) previewRef.current.srcObject = null;
      await r.disconnect();
      setError(
        e instanceof ApiRequestError
          ? e.body.message
          : 'Your camera and microphone work, but the live server could not be reached. Check your connection and try again.',
      );
    } finally {
      setConnecting(false);
    }
  };

  const toggle = async (kind: 'camera' | 'mic' | 'screen') => {
    if (!room) return;
    try {
      if (kind === 'camera') await room.localParticipant.setCameraEnabled(!devices.camera);
      if (kind === 'mic') await room.localParticipant.setMicrophoneEnabled(!devices.mic);
      if (kind === 'screen')
        await room.localParticipant.setScreenShareEnabled(!devices.screen, { audio: true });
    } catch (e) {
      setError(
        kind === 'screen'
          ? (e as Error)?.name === 'NotAllowedError'
            ? 'Screen sharing was cancelled or blocked. Choose a screen, window or tab in the browser’s dialog to share it.'
            : 'Screen sharing was not started.'
          : mediaError(e),
      );
    }
    refreshPreview(room);
  };

  const goLive = useAction(() => api(`${path}/go-live`, { body: {} }), {
    invalidate: ['/admin/live-classes'],
    success: 'You are live. Students can join now.',
  });
  const record = useAction(
    (on: boolean) => api(`${path}/recording/${on ? 'start' : 'stop'}`, { body: {} }),
    {
      invalidate: ['/admin/live-classes'],
      success: (r) =>
        (r as { recordingStatus: string }).recordingStatus === 'RECORDING'
          ? 'Recording.'
          : 'Recording stopped.',
    },
  );
  const end = useAction(() => api(`${path}/end`, { body: {} }), {
    invalidate: ['/admin/live-classes'],
    success: 'The class has ended.',
  });

  return (
    <div className="flex flex-col gap-3">
      <div className="relative aspect-video w-full overflow-hidden rounded-sm bg-[#14171b]">
        <video
          ref={previewRef}
          className="absolute inset-0 h-full w-full object-contain"
          autoPlay
          playsInline
          muted
        />
        {!room ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center text-white">
            <p className="max-w-sm text-sm text-white/75">
              Check your camera and microphone before going live. Students see nothing until you
              press Go live.
            </p>
            <Button
              onClick={() => void connect()}
              loading={connecting}
              disabled={c.status === 'ENDED'}
            >
              Start camera and microphone
            </Button>
          </div>
        ) : null}
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={!room}
          onClick={() => void toggle('camera')}
          aria-pressed={devices.camera}
        >
          {devices.camera ? (
            <Video size={16} strokeWidth={1.5} />
          ) : (
            <VideoOff size={16} strokeWidth={1.5} />
          )}
          {devices.camera ? 'Camera on' : 'Camera off'}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={!room}
          onClick={() => void toggle('mic')}
          aria-pressed={devices.mic}
        >
          {devices.mic ? (
            <Mic size={16} strokeWidth={1.5} />
          ) : (
            <MicOff size={16} strokeWidth={1.5} />
          )}
          {devices.mic ? 'Microphone on' : 'Microphone off'}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={!room}
          onClick={() => void toggle('screen')}
          aria-pressed={devices.screen}
        >
          <MonitorUp size={16} strokeWidth={1.5} />
          {devices.screen ? 'Stop sharing' : 'Share screen'}
        </Button>
        <span className="ml-auto flex flex-wrap gap-2">
          {c.status === 'SCHEDULED' ? (
            <Button
              size="sm"
              disabled={!room}
              loading={goLive.isPending}
              onClick={() => goLive.mutate(undefined)}
            >
              Go live
            </Button>
          ) : null}
          {c.status === 'LIVE' ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                loading={record.isPending}
                disabled={
                  c.recordingStatus === 'PROCESSING' ||
                  c.recordingStatus === 'READY' ||
                  c.recordingStatus === 'ATTACHED'
                }
                onClick={() => record.mutate(c.recordingStatus !== 'RECORDING')}
              >
                {c.recordingStatus === 'RECORDING' ? 'Stop recording' : 'Start recording'}
              </Button>
              <ConfirmButton
                label="End class"
                variant="secondary"
                title="End the class for everyone?"
                description="Students are disconnected, any recording stops, and attendance is finalised."
                confirmLabel="End class"
                onConfirm={async () => {
                  await end.mutateAsync(undefined);
                  await room?.disconnect();
                  setRoom(null);
                }}
              />
            </>
          ) : null}
        </span>
      </div>
    </div>
  );
}

function ChatControls({
  path,
  state,
}: {
  path: string;
  state: { chatLocked: boolean; slowModeSeconds: number } | null;
}) {
  const lock = useAction((locked: boolean) => api(`${path}/lock`, { body: { locked } }), {});
  const slow = useAction((seconds: number) => api(`${path}/slow-mode`, { body: { seconds } }), {});
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Button
        size="sm"
        variant="secondary"
        loading={lock.isPending}
        onClick={() => lock.mutate(!state?.chatLocked)}
      >
        {state?.chatLocked ? 'Reopen chat' : 'Pause chat'}
      </Button>
      <label className="flex items-center gap-2 text-ink-muted">
        Slow mode
        <Select
          aria-label="Slow mode"
          className="h-8 w-28"
          value={String(state?.slowModeSeconds ?? 0)}
          onValueChange={(v) => slow.mutate(Number(v))}
          options={[0, 10, 30, 60, 120].map((s) => ({
            value: String(s),
            label: s ? `${s} s` : 'Off',
          }))}
        />
      </label>
    </div>
  );
}

function MessageActions({ m, path }: { m: LiveChatMessage; path: string }) {
  const act = useAction((url: string) => api(url, { body: {} }), {});
  const mod = useAction(
    (v: { action: string; body: object }) => api(`${path}/${v.action}`, { body: v.body }),
    {
      invalidate: [`${path}/participants`],
      success: 'Done.',
    },
  );
  const small = 'rounded-sm px-1.5 py-0.5 text-xs text-ink-subtle hover:bg-sunken hover:text-ink';
  const userId = m.author.userId;
  return (
    <>
      {m.author.role !== 'student' ? (
        <button
          type="button"
          className={small}
          onClick={() => act.mutate(`${path}/messages/${m.id}/pin`)}
        >
          Pin
        </button>
      ) : null}
      <button
        type="button"
        className={small}
        onClick={() => act.mutate(`${path}/messages/${m.id}/delete`)}
      >
        Delete
      </button>
      {userId ? (
        <>
          <button
            type="button"
            className={small}
            onClick={() => mod.mutate({ action: 'mute', body: { userId, scope: 'SESSION' } })}
          >
            Mute
          </button>
          <ConfirmButton
            label="Mute always"
            variant="ghost"
            title={`Mute ${m.author.name} permanently?`}
            description="They cannot write in any live class until a moderator unmutes them."
            confirmLabel="Mute permanently"
            onConfirm={() =>
              mod.mutateAsync({ action: 'mute', body: { userId, scope: 'PERMANENT' } })
            }
          />
          <ConfirmButton
            label="Remove"
            variant="ghost"
            title={`Remove ${m.author.name} from this class?`}
            description="Their connection ends and they cannot rejoin this class. Other classes are not affected."
            confirmLabel="Remove from this class"
            onConfirm={() => mod.mutateAsync({ action: 'remove', body: { userId } })}
          />
        </>
      ) : null}
    </>
  );
}

function MutedStudents({ path }: { path: string }) {
  const { data } = useApi<{
    students: {
      userId: string;
      name: string;
      email: string;
      muted: string | null;
      removed: boolean;
    }[];
  }>(`${path}/participants`, { refetchInterval: 20_000 });
  const unmute = useAction((userId: string) => api(`${path}/unmute`, { body: { userId } }), {
    invalidate: [`${path}/participants`],
    success: 'Unmuted.',
  });
  const flagged = (data?.students ?? []).filter((s) => s.muted || s.removed);
  if (!flagged.length) return null;
  return (
    <section
      aria-label="Muted and removed students"
      className="border border-rule bg-surface px-3 py-2 text-sm"
    >
      <h2 className="mb-2 font-sans text-sm font-semibold">Muted and removed</h2>
      <ul className="flex flex-col gap-1">
        {flagged.map((s) => (
          <li key={s.userId} className="flex items-center justify-between gap-2">
            <span>
              {s.name}{' '}
              <span className="text-xs text-ink-subtle">
                {s.removed ? 'removed' : s.muted === 'PERMANENT' ? 'muted permanently' : 'muted'}
              </span>
            </span>
            {s.muted ? (
              <Button size="sm" variant="ghost" onClick={() => unmute.mutate(s.userId)}>
                Unmute
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
