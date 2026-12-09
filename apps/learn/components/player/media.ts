/**
 * The subset of HTMLMediaElement the player relies on. A <video> element, VdoCipher's player API
 * and the development timer below all provide it, so the no-skip and speed rules are written once.
 */
export interface MediaLike {
  currentTime: number;
  readonly duration: number;
  readonly paused: boolean;
  playbackRate: number;
  play(): Promise<void> | void;
  pause(): void;
  addEventListener(type: MediaEvent, listener: () => void): void;
  removeEventListener(type: MediaEvent, listener: () => void): void;
}

export type MediaEvent =
  'timeupdate' | 'play' | 'pause' | 'ratechange' | 'seeking' | 'ended' | 'loadedmetadata';

/**
 * Development only, when no video file is stored for a lecture: a silent timer of the lecture's
 * length that behaves like a media element, so heartbeats, seeking and speed rules can be tested
 * end to end without VdoCipher.
 */
export class SimulatedMedia extends EventTarget implements MediaLike {
  private position = 0;
  private rate = 1;
  private playing = false;
  private lastTick = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(readonly duration: number) {
    super();
  }

  get currentTime() {
    return this.position;
  }
  set currentTime(value: number) {
    this.position = Math.max(0, Math.min(value, this.duration));
    this.emit('seeking');
    this.emit('timeupdate');
  }
  get paused() {
    return !this.playing;
  }
  get playbackRate() {
    return this.rate;
  }
  set playbackRate(value: number) {
    this.rate = value;
    this.emit('ratechange');
  }

  play() {
    if (this.playing) return;
    if (this.position >= this.duration) this.position = 0;
    this.playing = true;
    this.lastTick = performance.now();
    this.timer = setInterval(() => this.tick(), 250);
    this.emit('play');
  }

  pause() {
    if (!this.playing) return;
    this.tick();
    this.playing = false;
    clearInterval(this.timer);
    this.emit('pause');
  }

  destroy() {
    clearInterval(this.timer);
  }

  private tick() {
    const now = performance.now();
    this.position = Math.min(
      this.duration,
      this.position + ((now - this.lastTick) / 1000) * this.rate,
    );
    this.lastTick = now;
    this.emit('timeupdate');
    if (this.position >= this.duration) {
      this.playing = false;
      clearInterval(this.timer);
      this.emit('pause');
      this.emit('ended');
    }
  }

  private emit(type: MediaEvent) {
    this.dispatchEvent(new Event(type));
  }

  override addEventListener(type: MediaEvent, listener: () => void) {
    super.addEventListener(type, listener);
  }
  override removeEventListener(type: MediaEvent, listener: () => void) {
    super.removeEventListener(type, listener);
  }
}

interface VdoPlayerApi {
  getInstance(iframe: HTMLIFrameElement): { video: MediaLike };
}
declare global {
  interface Window {
    VdoPlayer?: VdoPlayerApi;
  }
}

/** VdoCipher's player API (https://www.vdocipher.com/docs/player/v2/api-reference/). */
export function loadVdoCipherApi(): Promise<VdoPlayerApi> {
  if (window.VdoPlayer) return Promise.resolve(window.VdoPlayer);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://player.vdocipher.com/v2/api.js';
    script.async = true;
    script.onload = () =>
      window.VdoPlayer ? resolve(window.VdoPlayer) : reject(new Error('VdoCipher did not load.'));
    script.onerror = () => reject(new Error('VdoCipher could not be loaded.'));
    document.body.appendChild(script);
  });
}

export const formatTime = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};
