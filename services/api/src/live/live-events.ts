import { Injectable } from '@nestjs/common';
import type { Namespace } from 'socket.io';

export const classRoom = (classId: string) => `class:${classId}`;
export const studentInClassRoom = (classId: string, userId: string) =>
  `class:${classId}:user:${userId}`;
export const studentRoom = (userId: string) => `user:${userId}`;

/**
 * Pushes chat and moderation events to connected browsers. The chat gateway attaches the
 * Socket.IO namespace at start-up; REST moderation endpoints use this to broadcast.
 */
@Injectable()
export class LiveEvents {
  private namespace?: Namespace;

  attach(namespace: Namespace) {
    this.namespace = namespace;
  }

  toClass(classId: string, event: string, payload: unknown) {
    this.namespace?.to(classRoom(classId)).emit(event, payload);
  }

  toStudentInClass(classId: string, userId: string, event: string, payload: unknown) {
    this.namespace?.to(studentInClassRoom(classId, userId)).emit(event, payload);
  }

  toStudent(userId: string, event: string, payload: unknown) {
    this.namespace?.to(studentRoom(userId)).emit(event, payload);
  }

  /** Closes a removed student's chat connections for this class. */
  disconnectStudentFromClass(classId: string, userId: string) {
    this.namespace?.in(studentInClassRoom(classId, userId)).disconnectSockets(true);
  }
}
