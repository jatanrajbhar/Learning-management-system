import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { ApiEnv } from '@codeforge/validation';
import {
  AccessToken,
  EgressClient,
  EncodedFileOutput,
  EncodedFileType,
  RoomServiceClient,
  S3Upload,
  TrackSource,
  WebhookReceiver,
  type WebhookEvent,
} from 'livekit-server-sdk';
import { ApiError } from '../common/api-error.js';
import { API_ENV } from '../config/env.js';

/** The LiveKit server operations the API needs (replaced by a recorder in tests). */
export interface LiveKitGateway {
  ensureRoom(name: string): Promise<void>;
  deleteRoom(name: string): Promise<void>;
  removeParticipant(room: string, identity: string): Promise<void>;
  startRecording(room: string, fileKey: string): Promise<string>;
  stopRecording(egressId: string): Promise<void>;
}

export const LIVEKIT_GATEWAY = Symbol('LIVEKIT_GATEWAY');

/** Real LiveKit server (local Docker container or LiveKit Cloud). */
export class LiveKitServerGateway implements LiveKitGateway {
  private readonly logger = new Logger('LiveKit');
  private readonly rooms: RoomServiceClient;
  private readonly egress: EgressClient;

  constructor(private readonly env: ApiEnv) {
    const url = env.LIVEKIT_URL!;
    this.rooms = new RoomServiceClient(url, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
    this.egress = new EgressClient(url, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
  }

  async ensureRoom(name: string) {
    await this.rooms.createRoom({ name, emptyTimeout: 600, departureTimeout: 120 });
  }

  async deleteRoom(name: string) {
    try {
      await this.rooms.deleteRoom(name);
    } catch (error) {
      this.logger.warn(`deleteRoom ${name}: ${error instanceof Error ? error.message : error}`);
    }
  }

  async removeParticipant(room: string, identity: string) {
    try {
      await this.rooms.removeParticipant(room, identity);
    } catch {
      // Not connected at the moment: the removal record still blocks new tokens.
    }
  }

  async startRecording(room: string, fileKey: string): Promise<string> {
    const env = this.env;
    const output = new EncodedFileOutput({
      fileType: EncodedFileType.MP4,
      filepath: fileKey,
      output: {
        case: 's3',
        value: new S3Upload({
          accessKey: env.S3_ACCESS_KEY,
          secret: env.S3_SECRET_KEY,
          region: env.S3_REGION,
          endpoint: env.LIVEKIT_EGRESS_S3_ENDPOINT ?? env.S3_ENDPOINT,
          bucket: env.S3_BUCKET_PRIVATE,
          forcePathStyle: env.S3_FORCE_PATH_STYLE,
        }),
      },
    });
    const info = await this.egress.startRoomCompositeEgress(
      room,
      { file: output },
      { layout: 'speaker' },
    );
    return info.egressId;
  }

  async stopRecording(egressId: string) {
    await this.egress.stopEgress(egressId);
  }
}

/**
 * Access tokens and webhook verification for live classes (SPEC §2.8). Students get
 * subscribe-only tokens (they can watch and listen, never publish) and are hidden from other
 * viewers; the host can publish camera, microphone and screen.
 */
@Injectable()
export class LiveKitService {
  private readonly receiver: WebhookReceiver | null;

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    @Inject(LIVEKIT_GATEWAY) readonly gateway: LiveKitGateway,
  ) {
    this.receiver =
      env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET
        ? new WebhookReceiver(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET)
        : null;
  }

  get configured(): boolean {
    return Boolean(this.env.LIVEKIT_URL && this.env.LIVEKIT_PUBLIC_URL && this.receiver);
  }

  assertConfigured(): void {
    if (!this.configured) {
      throw new ApiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'live_unavailable',
        'Live classes are not set up on this server yet.',
      );
    }
  }

  get publicUrl(): string {
    return this.env.LIVEKIT_PUBLIC_URL!;
  }

  private token(identity: string, name: string, metadata: object, ttl: string) {
    return new AccessToken(this.env.LIVEKIT_API_KEY, this.env.LIVEKIT_API_SECRET, {
      identity,
      name,
      metadata: JSON.stringify(metadata),
      ttl,
    });
  }

  /** Watch and listen only; hidden from other viewers. */
  viewerToken(room: string, userId: string, name: string): Promise<string> {
    this.assertConfigured();
    const at = this.token(`u:${userId}`, name, { role: 'student' }, '3h');
    at.addGrant({
      room,
      roomJoin: true,
      canSubscribe: true,
      canPublish: false,
      canPublishData: false,
      canUpdateOwnMetadata: false,
      hidden: true,
    });
    return at.toJwt();
  }

  /** The host's studio: camera, microphone and screen share. */
  hostToken(room: string, adminId: string, name: string): Promise<string> {
    this.assertConfigured();
    const at = this.token(`a:${adminId}`, name, { role: 'host' }, '6h');
    at.addGrant({
      room,
      roomJoin: true,
      roomAdmin: true,
      canSubscribe: true,
      canPublish: true,
      canPublishData: false,
      canPublishSources: [
        TrackSource.CAMERA,
        TrackSource.MICROPHONE,
        TrackSource.SCREEN_SHARE,
        TrackSource.SCREEN_SHARE_AUDIO,
      ],
    });
    return at.toJwt();
  }

  /** Verifies the JWT LiveKit signs over the exact body (Authorization header). */
  async receiveWebhook(rawBody: string, authHeader: string | undefined): Promise<WebhookEvent> {
    if (!this.receiver) this.assertConfigured();
    try {
      return await this.receiver!.receive(rawBody, authHeader);
    } catch {
      throw ApiError.badRequest('invalid_signature', 'Webhook signature does not match.');
    }
  }
}

export function createLiveKitGateway(env: ApiEnv): LiveKitGateway {
  if (env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET)
    return new LiveKitServerGateway(env);
  const off = async () => {
    throw new ApiError(
      HttpStatus.SERVICE_UNAVAILABLE,
      'live_unavailable',
      'Live classes are not set up on this server yet.',
    );
  };
  return {
    ensureRoom: off,
    deleteRoom: off,
    removeParticipant: off,
    startRecording: off,
    stopRecording: off,
  };
}
