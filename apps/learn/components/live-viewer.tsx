'use client';

import { Alert, Button } from '@codeforge/ui';
import { api, ApiRequestError } from '@codeforge/ui/api';
import { Maximize } from 'lucide-react';
import {
  DisconnectReason,
  Room,
  RoomEvent,
  Track,
  type RemoteParticipant,
  type RemoteTrack,
} from 'livekit-client';
import { useEffect, useRef, useState } from 'react';
import { MovingWatermark } from '@/components/moving-watermark';

interface TokenReply {
  url: string;
  token: string;
  watermark: { name: string; mobile: string };
}

/**
 * The live class for a student (SPEC §2.8): watch and listen only. A shared screen is the main
 * picture with the presenter's camera in the corner; the moving watermark sits on top.
 */
export function LiveViewer({
  classId,
  onRemoved,
}: {
  classId: string;
  onRemoved: (message: string) => void;
}) {
  const [phase, setPhase] = useState<'idle' | 'joining' | 'joined' | 'ended'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [watermark, setWatermark] = useState<TokenReply['watermark'] | null>(null);
  const [hasVideo, setHasVideo] = useState(false);
  const [hasPip, setHasPip] = useState(false);
  const roomRef = useRef<Room | null>(null);
  const mainRef = useRef<HTMLVideoElement>(null);
  const pipRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const onRemovedRef = useRef(onRemoved);
  useEffect(() => {
    onRemovedRef.current = onRemoved;
  });

  useEffect(() => () => void roomRef.current?.disconnect(), []);

  /** Screen share in the main view when there is one, else the camera. */
  const layout = (room: Room) => {
    const host = [...room.remoteParticipants.values()][0] as RemoteParticipant | undefined;
    const video = (source: Track.Source) => host?.getTrackPublication(source)?.videoTrack;
    const screen = video(Track.Source.ScreenShare);
    const camera = video(Track.Source.Camera);
    const main = screen ?? camera;
    const pip = screen ? camera : undefined;
    if (mainRef.current) {
      if (main) main.attach(mainRef.current);
      else mainRef.current.srcObject = null;
    }
    if (pipRef.current) {
      if (pip) pip.attach(pipRef.current);
      else pipRef.current.srcObject = null;
    }
    setHasVideo(Boolean(main));
    setHasPip(Boolean(pip));
  };

  const join = async () => {
    setPhase('joining');
    setError(null);
    try {
      const reply = await api<TokenReply>(`/learn/live/${classId}/token`, { body: {} });
      setWatermark(reply.watermark);
      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;
      const relayout = () => layout(room);
      room
        .on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
          if (track.kind === Track.Kind.Audio) audioRef.current?.appendChild(track.attach());
          relayout();
        })
        .on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
          track.detach().forEach((el) => el.remove());
          relayout();
        })
        .on(RoomEvent.ParticipantConnected, relayout)
        .on(RoomEvent.ParticipantDisconnected, relayout)
        .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
          if (reason === DisconnectReason.PARTICIPANT_REMOVED) {
            onRemovedRef.current('You were removed from this class by the moderator.');
          }
          setPhase('ended');
        });
      await room.connect(reply.url, reply.token, { autoSubscribe: true });
      // The click on "Join" is the user gesture browsers require before playing sound.
      await room.startAudio();
      relayout();
      setPhase('joined');
    } catch (e) {
      if (e instanceof ApiRequestError && e.body.code === 'removed')
        onRemovedRef.current(e.body.message);
      setError(
        e instanceof ApiRequestError
          ? e.body.message
          : 'The class could not be joined. Check your connection and try again.',
      );
      setPhase('idle');
    }
  };

  const fullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen();
  };

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={containerRef}
        className="relative aspect-video w-full overflow-hidden rounded-sm bg-[#14171b] select-none"
        onContextMenu={(e) => e.preventDefault()}
      >
        <video
          ref={mainRef}
          className="absolute inset-0 h-full w-full object-contain"
          autoPlay
          playsInline
          muted
        />
        <video
          ref={pipRef}
          className={`absolute right-3 bottom-3 z-10 w-1/4 max-w-56 rounded-sm border border-white/20 object-cover ${hasPip ? '' : 'hidden'}`}
          autoPlay
          playsInline
          muted
        />
        <div ref={audioRef} className="hidden" />
        {watermark && phase === 'joined' ? (
          <MovingWatermark name={watermark.name} mobile={watermark.mobile} />
        ) : null}

        {phase !== 'joined' ? (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 px-6 text-center text-white">
            {phase === 'ended' ? (
              <p className="text-sm text-white/80">You have left the class.</p>
            ) : (
              <>
                <p className="max-w-sm text-sm text-white/80">
                  The class is live. Join to watch and listen.
                </p>
                <Button onClick={() => void join()} loading={phase === 'joining'}>
                  Join the class
                </Button>
              </>
            )}
          </div>
        ) : !hasVideo ? (
          <div className="absolute inset-0 z-0 flex items-center justify-center text-sm text-white/70">
            Waiting for the presenter’s video…
          </div>
        ) : null}

        {phase === 'joined' ? (
          <button
            type="button"
            onClick={fullscreen}
            aria-label="Full screen"
            className="absolute top-3 right-3 z-20 rounded-sm bg-black/50 p-1.5 text-white hover:bg-black/70 focus-visible:outline-2 focus-visible:outline-white"
          >
            <Maximize size={16} strokeWidth={1.5} />
          </button>
        ) : null}
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <p className="text-xs text-ink-subtle">You can watch and listen; questions go in the chat.</p>
    </div>
  );
}
