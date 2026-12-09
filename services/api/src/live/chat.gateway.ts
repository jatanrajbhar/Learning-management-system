import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayConnection,
  type OnGatewayInit,
} from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { ApiError } from '../common/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import { ChatService, type ChatActor } from './chat.service.js';
import { classRoom, LiveEvents, studentInClassRoom, studentRoom } from './live-events.js';

const errorBody = (error: unknown) =>
  error instanceof ApiError
    ? (error.getResponse() as { code: string; message: string })
    : { code: 'error', message: 'Something went wrong. Please try again.' };

/**
 * Live chat over Socket.IO (namespace /live). A connection is authenticated by a one-time
 * ticket issued through LEARN or ADMIN; every message is checked by ChatService.
 */
@WebSocketGateway({ namespace: '/live' })
export class ChatGateway implements OnGatewayInit, OnGatewayConnection {
  private readonly logger = new Logger(ChatGateway.name);
  @WebSocketServer() server!: Namespace;

  constructor(
    private readonly chat: ChatService,
    private readonly events: LiveEvents,
    private readonly prisma: PrismaService,
  ) {}

  afterInit(namespace: Namespace) {
    this.events.attach(namespace);
  }

  async handleConnection(socket: Socket) {
    try {
      const actor = await this.chat.redeemTicket(
        (socket.handshake.auth as { ticket?: unknown } | undefined)?.ticket,
      );
      const live = await this.prisma.liveClass.findUnique({ where: { id: actor.classId } });
      if (!live || live.status === 'CANCELLED')
        throw new ApiError(404, 'not_found', 'This class is not available.');
      if (actor.kind === 'student') await this.chat.assertStudentMayJoin(actor.userId, live);
      socket.data.actor = actor;
      await socket.join(classRoom(actor.classId));
      if (actor.kind === 'student') {
        await socket.join([
          studentInClassRoom(actor.classId, actor.userId),
          studentRoom(actor.userId),
        ]);
      }
      socket.emit('init', await this.chat.snapshot(actor));
    } catch (error) {
      socket.emit('chat:error', errorBody(error));
      socket.disconnect(true);
    }
  }

  @SubscribeMessage('message:send')
  async send(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
    const actor = socket.data.actor as ChatActor | undefined;
    if (!actor)
      return { ok: false, code: 'unauthenticated', message: 'Reload the page to rejoin the chat.' };
    try {
      const message = await this.chat.send(actor, body);
      return { ok: true, id: message.id };
    } catch (error) {
      if (!(error instanceof ApiError))
        this.logger.error(error instanceof Error ? error.message : error);
      return { ok: false, ...errorBody(error) };
    }
  }
}
