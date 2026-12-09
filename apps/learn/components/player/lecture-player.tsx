'use client';

import { Alert, Button } from '@codeforge/ui';
import { api, ApiRequestError } from '@codeforge/ui/api';
import { Maximize, Pause, Play } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { MovingWatermark } from '@/components/moving-watermark';
import { formatTime, loadVdoCipherApi, SimulatedMedia, type MediaLike } from './media';

type Source =
  | { kind: 'vdocipher'; otp: string; playbackInfo: string }
  | { kind: 'file'; url: string }
  | { kind: 'simulated' };

interface Session {
  sessionId: string;
  source: Source;
  durationSec: number;
  resumeAt: number;
  furthest: number;
  heartbeatSeconds: number;
  maxSpeed: number;
  pauseOnHiddenTab: boolean;
  watermark: { name: string; mobile: string };
}

interface HeartbeatReply {
  acceptedPosition: number;
  furthest: number;
  seekBlocked: boolean;
  maxSpeed: number;
  watchedPercent: number;
  videoCompleted: boolean;
  rewatchRequired: boolean;
}

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
const NO_SKIP = 'You can rewind, but not skip ahead of the furthest point you have watched.';

/**
 * The lecture player (SPEC §2.4–2.5). The browser applies the rules for a smooth experience —
 * no seeking past the furthest watched point, no speed above the admin maximum — but only the
 * server's judgement of the 10-second heartbeats counts towards completion.
 */
export function LecturePlayer({
  subChapterId,
  title,
  initialWatchedPercent,
  onProgress,
  positionRef,
}: {
  subChapterId: string;
  title: string;
  initialWatchedPercent: number;
  onProgress: (p: { watchedPercent: number; videoCompleted: boolean }) => void;
  /** Kept up to date with the playhead (seconds), for features that need "where am I", like notes. */
  positionRef?: { current: number };
}) {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Bumped when a media engine is attached; the engine itself lives in mediaRef. */
  const [mediaVersion, setMediaVersion] = useState(0);
  const [ui, setUi] = useState({
    time: 0,
    paused: true,
    rate: 1,
    furthest: 0,
    watched: initialWatchedPercent,
  });
  const [notice, setNotice] = useState<string | null>(null);
  const mediaRef = useRef<MediaLike | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const furthestRef = useRef(0);
  const inFlight = useRef(false);
  /** Whether playback ran at any time since the last heartbeat (the player is already paused at "ended"). */
  const playedRef = useRef(false);
  const onProgressRef = useRef(onProgress);
  useEffect(() => {
    onProgressRef.current = onProgress;
  });

  const attach = useCallback((media: MediaLike) => {
    mediaRef.current = media;
    setMediaVersion((v) => v + 1);
  }, []);

  // Start a playback session.
  useEffect(() => {
    let cancelled = false;
    api<Session>(`/learn/sub-chapters/${subChapterId}/playback`, { body: {} })
      .then((s) => {
        if (cancelled) return;
        furthestRef.current = s.furthest;
        setSession(s);
        setUi((u) => ({ ...u, time: s.resumeAt, furthest: s.furthest }));
      })
      .catch((e: unknown) => {
        if (!cancelled)
          setError(
            e instanceof ApiRequestError ? e.body.message : 'The lecture could not be loaded.',
          );
      });
    return () => {
      cancelled = true;
    };
  }, [subChapterId]);

  // The development timer stands in for a video element.
  useEffect(() => {
    if (session?.source.kind !== 'simulated') return;
    const sim = new SimulatedMedia(session.durationSec);
    sim.currentTime = session.resumeAt;
    const id = setTimeout(() => attach(sim), 0);
    return () => {
      clearTimeout(id);
      sim.destroy();
    };
  }, [session, attach]);

  const sendHeartbeat = useCallback(async () => {
    const media = mediaRef.current;
    if (!session || !media || inFlight.current) return;
    inFlight.current = true;
    const playing = playedRef.current || !media.paused;
    playedRef.current = !media.paused;
    try {
      const reply = await api<HeartbeatReply>(
        `/learn/watch-sessions/${session.sessionId}/heartbeat`,
        {
          body: { position: media.currentTime, rate: media.playbackRate, playing },
        },
      );
      furthestRef.current = Math.max(
        reply.furthest,
        Math.min(furthestRef.current, reply.furthest + 2),
      );
      if (reply.seekBlocked) {
        media.currentTime = reply.acceptedPosition;
        setNotice(NO_SKIP);
      }
      setUi((u) => ({ ...u, furthest: furthestRef.current, watched: reply.watchedPercent }));
      onProgressRef.current({
        watchedPercent: reply.watchedPercent,
        videoCompleted: reply.videoCompleted,
      });
    } catch (e) {
      if (e instanceof ApiRequestError && e.status === 410) {
        media.pause();
        setError(e.body.message);
      }
    } finally {
      inFlight.current = false;
    }
  }, [session]);

  // Rules, heartbeats and page lifecycle, once the media is ready.
  useEffect(() => {
    const media = mediaRef.current;
    if (!session || !media || mediaVersion === 0) return;
    const max = session.maxSpeed;
    const onSeeking = () => {
      if (media.currentTime > furthestRef.current + 1) {
        media.currentTime = furthestRef.current;
        setNotice(NO_SKIP);
      }
    };
    const onTime = () => {
      const t = media.currentTime;
      if (positionRef) positionRef.current = t;
      if (!media.paused) playedRef.current = true;
      if (!media.paused && t <= furthestRef.current + 2)
        furthestRef.current = Math.max(furthestRef.current, t);
      setUi((u) => ({ ...u, time: t, paused: media.paused, furthest: furthestRef.current }));
    };
    const onRate = () => {
      if (media.playbackRate > max) media.playbackRate = max;
      setUi((u) => ({ ...u, rate: media.playbackRate }));
    };
    const onState = () => {
      if (!media.paused) playedRef.current = true;
      setUi((u) => ({ ...u, paused: media.paused }));
      void sendHeartbeat();
    };
    const events = [
      ['seeking', onSeeking],
      ['timeupdate', onTime],
      ['ratechange', onRate],
      ['pause', onState],
      ['play', onState],
      ['ended', onState],
    ] as const;
    for (const [type, fn] of events) media.addEventListener(type, fn);
    const beat = setInterval(() => void sendHeartbeat(), session.heartbeatSeconds * 1000);
    const onVisibility = () => {
      if (document.hidden && session.pauseOnHiddenTab) media.pause();
    };
    const onPageHide = () =>
      navigator.sendBeacon(`/api/learn/watch-sessions/${session.sessionId}/end`);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      for (const [type, fn] of events) media.removeEventListener(type, fn);
      clearInterval(beat);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      onPageHide();
    };
  }, [session, mediaVersion, sendHeartbeat, positionRef]);

  // VdoCipher: its own controls, our rules through its player API.
  const iframeRef = useCallback(
    (iframe: HTMLIFrameElement | null) => {
      if (!iframe || session?.source.kind !== 'vdocipher') return;
      loadVdoCipherApi()
        .then((vdo) => {
          const video = vdo.getInstance(iframe).video;
          const resume = () => {
            if (session.resumeAt > 0) video.currentTime = session.resumeAt;
            video.removeEventListener('loadedmetadata', resume);
          };
          video.addEventListener('loadedmetadata', resume);
          attach(video);
        })
        .catch(() =>
          setError('The video player could not be loaded. Check your connection and reload.'),
        );
    },
    [session, attach],
  );

  const videoRef = useCallback(
    (video: HTMLVideoElement | null) => {
      if (!video || !session) return;
      video.addEventListener(
        'loadedmetadata',
        () => {
          if (session.resumeAt > 0) video.currentTime = session.resumeAt;
        },
        { once: true },
      );
      attach(video);
    },
    [session, attach],
  );

  const seekTo = (target: number) => {
    const media = mediaRef.current;
    if (!media) return;
    if (target > furthestRef.current + 1) {
      setNotice(NO_SKIP);
      media.currentTime = furthestRef.current;
    } else media.currentTime = Math.max(0, target);
  };

  const toggle = () => {
    const media = mediaRef.current;
    if (!media) return;
    if (media.paused) void media.play();
    else media.pause();
  };

  const setRate = (rate: number) => {
    if (mediaRef.current) mediaRef.current.playbackRate = rate;
  };

  const fullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen();
  };

  if (error) {
    return (
      <Alert tone="error" title="The lecture is not playing">
        {error}{' '}
        <button type="button" className="underline" onClick={() => window.location.reload()}>
          Reload
        </button>
      </Alert>
    );
  }

  const duration = session?.durationSec ?? 0;
  const custom = session !== null && session.source.kind !== 'vdocipher';
  const speeds = SPEEDS.filter((s) => s <= (session?.maxSpeed ?? 1));

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={containerRef}
        className="relative aspect-video w-full overflow-hidden rounded-sm bg-[#14171b] select-none"
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (!custom) return;
          const at = mediaRef.current?.currentTime ?? 0;
          if (e.key === ' ' || e.key === 'k') {
            e.preventDefault();
            toggle();
          } else if (e.key === 'ArrowLeft') seekTo(at - 10);
          else if (e.key === 'ArrowRight') seekTo(at + 10);
        }}
      >
        {!session ? (
          <div className="flex h-full items-center justify-center text-sm text-white/70">
            Loading the lecture…
          </div>
        ) : session.source.kind === 'vdocipher' ? (
          <iframe
            ref={iframeRef}
            title={title}
            src={`https://player.vdocipher.com/v2/?otp=${encodeURIComponent(session.source.otp)}&playbackInfo=${encodeURIComponent(session.source.playbackInfo)}`}
            className="absolute inset-0 h-full w-full border-0"
            allow="encrypted-media"
          />
        ) : session.source.kind === 'file' ? (
          <video
            ref={videoRef}
            src={session.source.url}
            className="absolute inset-0 h-full w-full"
            playsInline
            preload="metadata"
            controlsList="nodownload noremoteplayback noplaybackrate"
            disablePictureInPicture
            onClick={toggle}
          />
        ) : (
          <button
            type="button"
            onClick={toggle}
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 pb-12 text-center text-white"
            aria-label={ui.paused ? 'Play' : 'Pause'}
          >
            <span className="font-mono text-4xl tabular-nums sm:text-5xl">
              {formatTime(ui.time)}
            </span>
            <span className="hidden max-w-md text-xs text-white/60 sm:block">
              Development lecture: no video file is stored, so a silent timer of the same length
              stands in. Progress, seeking and speed rules work exactly as with VdoCipher.
            </span>
          </button>
        )}
        {session ? (
          <MovingWatermark name={session.watermark.name} mobile={session.watermark.mobile} />
        ) : null}

        {custom ? (
          <div className="absolute inset-x-0 bottom-0 z-20 flex items-center gap-2 bg-black/55 px-2 py-1.5 text-white sm:gap-3 sm:px-3">
            <button
              type="button"
              onClick={toggle}
              className="rounded-sm p-1.5 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"
              aria-label={ui.paused ? 'Play' : 'Pause'}
            >
              {ui.paused ? (
                <Play size={18} strokeWidth={1.5} />
              ) : (
                <Pause size={18} strokeWidth={1.5} />
              )}
            </button>
            <span className="font-mono text-xs whitespace-nowrap tabular-nums">
              {formatTime(ui.time)} / {formatTime(duration)}
            </span>
            <div className="relative min-w-0 flex-1">
              {/* The watched part is shown; the slider will not go beyond it. */}
              <div
                className="pointer-events-none absolute top-1/2 left-0 h-1 -translate-y-1/2 rounded-full bg-white/35"
                style={{ width: `${duration ? (ui.furthest / duration) * 100 : 0}%` }}
              />
              <input
                type="range"
                min={0}
                max={duration || 1}
                step={1}
                value={ui.time}
                onChange={(e) => seekTo(Number(e.target.value))}
                aria-label="Position in the lecture"
                aria-valuetext={`${formatTime(ui.time)} of ${formatTime(duration)}`}
                className="relative w-full accent-white"
              />
            </div>
            <label className="sr-only" htmlFor={`speed-${subChapterId}`}>
              Playback speed
            </label>
            <select
              id={`speed-${subChapterId}`}
              value={ui.rate}
              onChange={(e) => setRate(Number(e.target.value))}
              className="rounded-sm bg-black/40 px-1 py-1 font-mono text-xs text-white"
            >
              {speeds.map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={fullscreen}
              className="rounded-sm p-1.5 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"
              aria-label="Full screen"
            >
              <Maximize size={16} strokeWidth={1.5} />
            </button>
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-subtle">
        <span>
          Watched {ui.watched}% · up to {session?.maxSpeed ?? 1.5}× speed
          {session?.source.kind === 'simulated' ? (
            <span className="sm:hidden"> · development timer (no video file stored)</span>
          ) : null}
        </span>
        {notice ? (
          <span role="status" className="text-ink-muted">
            {notice}
          </span>
        ) : null}
        {session && !custom ? (
          <Button size="sm" variant="ghost" onClick={fullscreen}>
            Full screen with watermark
          </Button>
        ) : null}
      </div>
    </div>
  );
}
