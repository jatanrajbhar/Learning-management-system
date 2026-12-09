import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { ApiEnv } from '@codeforge/validation';
import { ApiError } from '../common/api-error.js';
import { API_ENV } from '../config/env.js';
import { StorageService } from '../storage/storage.service.js';

export interface VideoMetadata {
  title: string | null;
  durationSec: number;
  ready: boolean;
}

const VDOCIPHER_API = 'https://dev.vdocipher.com/api';

/** What the LEARN player needs to start playback. */
export type PlaybackSource =
  | { kind: 'vdocipher'; otp: string; playbackInfo: string }
  /** Development only: an MP4 from private storage, streamed through the API. */
  | { kind: 'file'; url: string }
  /** Development only, no file stored: the player runs a silent timer of the video's length. */
  | { kind: 'simulated' };

/**
 * Video host behind one interface (SPEC §2.4), so it can be switched later (e.g. Mux with DRM):
 * metadata for linking in ADMIN, and short-lived playback for LEARN.
 *
 * Screen capture cannot be prevented on every device. DRM, the moving watermark (name and masked
 * mobile) and the Terms are the layered control.
 */
@Injectable()
export class VideoProviderService {
  private readonly logger = new Logger(VideoProviderService.name);

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly storage: StorageService,
  ) {}

  /**
   * Playback for one viewing. VdoCipher OTPs expire after 5 minutes (enough to start playing) and
   * carry VdoCipher's own moving text watermark, which stays visible in its fullscreen mode.
   */
  async playbackSource(
    video: { provider: 'VDOCIPHER' | 'DEV_LOCAL'; externalId: string },
    viewer: { watermark: string },
    streamUrl: string,
  ): Promise<PlaybackSource> {
    if (video.provider === 'DEV_LOCAL') {
      if (this.env.NODE_ENV === 'production' && !this.env.DEMO_MODE) {
        throw new ApiError(
          HttpStatus.SERVICE_UNAVAILABLE,
          'video_unavailable',
          'This lecture is not available yet.',
        );
      }
      return (await this.storage.head(video.externalId))
        ? { kind: 'file', url: streamUrl }
        : { kind: 'simulated' };
    }
    const secret = this.env.VDOCIPHER_API_SECRET;
    if (!secret) {
      throw new ApiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'video_unavailable',
        'Video playback is not configured on this server.',
      );
    }
    const annotate = JSON.stringify([
      {
        type: 'rtext',
        text: viewer.watermark,
        alpha: '0.30',
        color: '0x1B1F24',
        size: '13',
        interval: '5000',
      },
    ]);
    let res: Response;
    try {
      res = await fetch(`${VDOCIPHER_API}/videos/${encodeURIComponent(video.externalId)}/otp`, {
        method: 'POST',
        headers: {
          Authorization: `Apisecret ${secret}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ ttl: 300, annotate }),
        signal: AbortSignal.timeout(8000),
      });
    } catch (error) {
      this.logger.error(`VdoCipher OTP failed: ${error instanceof Error ? error.message : error}`);
      throw new ApiError(
        HttpStatus.BAD_GATEWAY,
        'video_host_unavailable',
        'The video service did not respond. Please try again.',
      );
    }
    if (!res.ok) {
      this.logger.error(`VdoCipher OTP returned ${res.status} for ${video.externalId}`);
      throw new ApiError(
        HttpStatus.BAD_GATEWAY,
        'video_host_error',
        'The video could not be started. Please try again.',
      );
    }
    const data = (await res.json()) as { otp?: string; playbackInfo?: string };
    if (!data.otp || !data.playbackInfo) {
      throw new ApiError(
        HttpStatus.BAD_GATEWAY,
        'video_host_error',
        'The video could not be started. Please try again.',
      );
    }
    return { kind: 'vdocipher', otp: data.otp, playbackInfo: data.playbackInfo };
  }

  /** True when VdoCipher can be asked for a video's details. */
  get canLookUpVdoCipher(): boolean {
    return Boolean(this.env.VDOCIPHER_API_SECRET);
  }

  /** Reads title, running time and processing status from VdoCipher. */
  async lookUpVdoCipher(videoId: string): Promise<VideoMetadata> {
    const secret = this.env.VDOCIPHER_API_SECRET;
    if (!secret) throw new Error('VDOCIPHER_API_SECRET is not set.');
    let res: Response;
    try {
      res = await fetch(`${VDOCIPHER_API}/videos/${encodeURIComponent(videoId)}`, {
        headers: { Authorization: `Apisecret ${secret}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
    } catch (error) {
      this.logger.error(
        `VdoCipher lookup failed: ${error instanceof Error ? error.message : error}`,
      );
      throw new ApiError(
        HttpStatus.BAD_GATEWAY,
        'video_host_unavailable',
        'VdoCipher could not be reached. Try again shortly.',
      );
    }
    if (res.status === 404) {
      throw ApiError.badRequest('video_not_found', 'VdoCipher has no video with that id.', {
        externalId: 'VdoCipher has no video with that id.',
      });
    }
    if (!res.ok) {
      throw new ApiError(
        HttpStatus.BAD_GATEWAY,
        'video_host_error',
        `VdoCipher returned an error (${res.status}).`,
      );
    }
    const data = (await res.json()) as { title?: string; length?: number; status?: string };
    return {
      title: data.title ?? null,
      durationSec: Math.round(Number(data.length ?? 0)),
      ready: String(data.status ?? '').toLowerCase() === 'ready',
    };
  }
}
