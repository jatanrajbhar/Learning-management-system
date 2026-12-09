import type { ApiEnv } from '@codeforge/validation';
import { AccessToken } from 'livekit-server-sdk';
import { createHash } from 'node:crypto';
import { io, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Clock } from '../src/common/clock.js';
import { API_ENV } from '../src/config/env.js';
import { CONTENT_ACCESS, OUTLINE_ONLY } from '../src/learn/content-access.guard.js';
import { LearnLiveController } from '../src/live/learn-live.controller.js';
import { LiveService } from '../src/live/live.service.js';
import { LiveKitService, type LiveKitGateway } from '../src/live/livekit.service.js';
import {
  ADMIN_ORIGIN,
  browser,
  createAdmin,
  createHarness,
  resetState,
  STUDENT,
  type Harness,
} from './harness.js';

let h: Harness;
let env: ApiEnv;
let clock: Clock;
let now = Date.now();
const calls: string[] = [];
const sockets: Socket[] = [];

/** Records what would have been sent to the LiveKit server. */
const fakeGateway: LiveKitGateway = {
  ensureRoom: async (name) => void calls.push(`ensure:${name}`),
  deleteRoom: async (name) => void calls.push(`delete:${name}`),
  removeParticipant: async (_room, identity) => void calls.push(`remove:${identity}`),
  startRecording: async (_room, key) => {
    calls.push(`record:${key}`);
    return 'EG_test123';
  },
  stopRecording: async (id) => void calls.push(`stop:${id}`),
};

beforeAll(async () => {
  h = await createHarness({ listen: true });
  env = h.app.get<ApiEnv>(API_ENV);
  env.ADMIN_REQUIRE_TOTP = false;
  clock = h.app.get(Clock);
  clock.now = () => now;
  Object.assign(h.app.get(LiveKitService), { gateway: fakeGateway });
});
afterAll(async () => {
  env.ADMIN_REQUIRE_TOTP = true;
  await h.close();
});
afterEach(() => {
  for (const s of sockets.splice(0)) s.disconnect();
});

type Agent = ReturnType<typeof browser>;
let courseId: string;
let chapterId: string;

beforeEach(async () => {
  now = Date.now();
  calls.length = 0;
  await resetState(h);
  const course = await h.prisma.course.create({
    data: {
      slug: 'full-stack-web-development',
      title: 'Full-Stack Web Development — Foundation',
      description: 'x',
      status: 'PUBLISHED',
      pricePaise: 1_499_900,
      validityDays: 365,
      chapters: { create: { position: 1, title: 'JavaScript essentials', status: 'PUBLISHED' } },
    },
    include: { chapters: true },
  });
  courseId = course.id;
  chapterId = course.chapters[0]!.id;
});

async function student(email = STUDENT.email, mobile = STUDENT.mobile, entitled = true) {
  const b = browser(h);
  expect((await b.post('/v1/auth/register', { ...STUDENT, email, mobile })).status).toBe(201);
  const user = await h.prisma.user.findUniqueOrThrow({ where: { email } });
  if (entitled) {
    await h.prisma.entitlement.create({
      data: {
        userId: user.id,
        courseId,
        source: 'ADMIN_GRANT',
        validFrom: new Date(now - 1000),
        validUntil: new Date(now + 30 * 86_400_000),
      },
    });
  }
  return { b, user };
}

async function staff(role: string, permissions: string[]): Promise<{ b: Agent; id: string }> {
  const email = `${role.toLowerCase().replace(/\s+/g, '.')}@codeforge.local`;
  const admin = await createAdmin(h, { email, password: 'Staff-Password-2026', role, permissions });
  const b = browser(h, ADMIN_ORIGIN);
  expect(
    (await b.post('/v1/admin/auth/login', { email, password: 'Staff-Password-2026' })).status,
  ).toBe(200);
  return { b, id: admin.id };
}
const faculty = () =>
  staff('Faculty', ['live.host', 'live.moderate', 'courses.read', 'courses.write']);

async function scheduleClass(
  b: Agent,
  minutesFromNow = 60,
  title = 'Building a REST API with Express',
) {
  const res = await b.post('/v1/admin/live-classes', {
    courseId,
    title,
    description: 'Worked cases.',
    scheduledStartAt: new Date(now + minutesFromNow * 60_000).toISOString(),
    scheduledDurationMin: 75,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { id: string; roomName: string };
}

const jwtClaims = (token: string) =>
  JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as {
    sub: string;
    name: string;
    video: Record<string, unknown>;
  };

/** Posts a webhook exactly as LiveKit signs it: a JWT whose sha256 claim covers the body. */
async function livekitWebhook(event: object, secret = 'test-livekit-secret-0123456789abcdef') {
  const raw = JSON.stringify(event);
  const at = new AccessToken('test_key', secret);
  at.sha256 = createHash('sha256').update(raw).digest('base64');
  return browser(h)
    .agent.post('/v1/webhooks/livekit')
    .set('Content-Type', 'application/webhook+json')
    .set('Authorization', await at.toJwt())
    .send(raw);
}

const seconds = (d: Date) => String(Math.floor(d.getTime() / 1000));
let eventCounter = 0;
const participant = (
  kind: 'participant_joined' | 'participant_left',
  room: string,
  userId: string,
  at: Date,
) => ({
  id: `EV_${++eventCounter}`,
  event: kind,
  room: { name: room },
  participant: { identity: `u:${userId}`, sid: `PA_${userId.slice(0, 6)}` },
  createdAt: seconds(at),
});

async function connect(ticket: string) {
  const socket = io(`${h.url}/live`, {
    auth: { ticket },
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
  });
  sockets.push(socket);
  const init = await new Promise<Record<string, unknown>>((resolve, reject) => {
    socket.once('init', resolve);
    socket.once('chat:error', (e: { code: string }) => reject(new Error(e.code)));
    socket.once('connect_error', reject);
    setTimeout(() => reject(new Error('timeout')), 5000);
  });
  return { socket, init };
}
const send = (s: Socket, body: string) =>
  s.timeout(5000).emitWithAck('message:send', { body }) as Promise<{
    ok: boolean;
    code?: string;
    message?: string;
  }>;
const next = <T = unknown>(s: Socket, event: string) =>
  new Promise<T>((resolve, reject) => {
    s.once(event, resolve);
    setTimeout(() => reject(new Error(`no ${event}`)), 5000);
  });
const clearChatLimits = async () => {
  const keys = await h.redis.client.keys('chat:rl:*');
  if (keys.length) await h.redis.client.del(...keys);
};

// ---------------------------------------------------------------------------

describe('scheduling (ADMIN)', () => {
  it('schedules, edits and cancels a class; cancelling emails subscribed students only', async () => {
    const { b } = await faculty();
    await student();
    await student('not.subscribed@example.com', '98200 00005', false);

    const past = await b.post('/v1/admin/live-classes', {
      courseId,
      title: 'Too late for this',
      scheduledStartAt: new Date(now - 3600_000).toISOString(),
      scheduledDurationMin: 60,
    });
    expect(past.status).toBe(400);
    expect(past.body.fieldErrors.scheduledStartAt).toBeDefined();

    const live = await scheduleClass(b);
    expect(
      (
        await b.patch(`/v1/admin/live-classes/${live.id}`, {
          courseId,
          title: 'React state in practice',
          scheduledStartAt: new Date(now + 2 * 3600_000).toISOString(),
          scheduledDurationMin: 90,
        })
      ).status,
    ).toBe(200);
    const list = await b.get('/v1/admin/live-classes?scope=upcoming');
    expect(list.body.classes[0]).toMatchObject({
      title: 'React state in practice',
      scheduledDurationMin: 90,
    });

    h.mail.clear();
    expect((await b.post(`/v1/admin/live-classes/${live.id}/cancel`)).status).toBe(200);
    expect(h.mail.messages.map((m) => m.to)).toEqual([STUDENT.email]);
    expect(h.mail.messages[0]!.subject).toMatch(/^Cancelled: live class/);
    expect(await h.prisma.auditLog.count({ where: { action: { startsWith: 'live.' } } })).toBe(3);
  });

  it('needs the host permission to schedule', async () => {
    const { b } = await staff('Support', ['live.moderate']);
    const res = await b.post('/v1/admin/live-classes', {
      courseId,
      title: 'Not allowed',
      scheduledStartAt: new Date(now + 3600_000).toISOString(),
      scheduledDurationMin: 60,
    });
    expect(res.status).toBe(403);
  });
});

describe('reminders (24 h and 15 min)', () => {
  it('sends each reminder once, to subscribed students only', async () => {
    const { b } = await faculty();
    await student();
    await student('not.subscribed@example.com', '98200 00005', false);
    await scheduleClass(b, 20 * 60);
    const live = h.app.get(LiveService);

    h.mail.clear();
    expect((await live.sendDueReminders()).sent).toBe(1);
    expect(h.mail.messages[0]).toMatchObject({ to: STUDENT.email });
    expect(h.mail.messages[0]!.subject).toMatch(/^Tomorrow: live class/);
    expect((await live.sendDueReminders()).sent).toBe(0);

    now += 20 * 3600_000 - 10 * 60_000; // 10 minutes before the start
    expect((await live.sendDueReminders()).sent).toBe(1);
    expect(h.mail.messages[1]!.subject).toMatch(/^Starting in 15 minutes/);
    expect((await live.sendDueReminders()).sent).toBe(0);
  });

  it('a class scheduled at short notice gets only the 15-minute reminder', async () => {
    const { b } = await faculty();
    await student();
    await scheduleClass(b, 10);
    h.mail.clear();
    expect((await h.app.get(LiveService).sendDueReminders()).sent).toBe(1);
    expect(h.mail.messages[0]!.subject).toMatch(/^Starting in 15 minutes/);
    expect((await h.app.get(LiveService).sendDueReminders()).sent).toBe(0);
  });
});

describe('joining a live class (LEARN)', () => {
  it('every live route declares its access rule', () => {
    const proto = LearnLiveController.prototype as unknown as Record<string, unknown>;
    const routes = Object.getOwnPropertyNames(proto).filter(
      (n) => n !== 'constructor' && Reflect.getMetadata('path', proto[n] as object) !== undefined,
    );
    expect(routes.length).toBeGreaterThanOrEqual(5);
    for (const n of routes) {
      const handler = proto[n] as object;
      expect(
        Reflect.getMetadata(CONTENT_ACCESS, handler) ?? Reflect.getMetadata(OUTLINE_ONLY, handler),
        n,
      ).toBeDefined();
    }
  });

  it('subscribers only; tokens open when the class is live; viewers can watch, never publish', async () => {
    const { b: host, id: hostId } = await faculty();
    const live = await scheduleClass(host);
    const { b: other } = await student('not.subscribed@example.com', '98200 00005', false);
    for (const path of [`/v1/learn/live/${live.id}`, `/v1/learn/live/${live.id}/calendar.ics`]) {
      expect((await other.get(path)).status, path).toBe(403);
    }
    expect((await other.post(`/v1/learn/live/${live.id}/token`)).status).toBe(403);

    const { b } = await student();
    const detail = await b.get(`/v1/learn/live/${live.id}`);
    expect(detail.body).toMatchObject({ status: 'SCHEDULED', removed: false });
    expect(JSON.stringify(detail.body)).not.toContain(live.roomName);
    expect((await b.get('/v1/learn/live')).body.upcoming).toHaveLength(1);
    const ics = await b.get(`/v1/learn/live/${live.id}/calendar.ics`);
    expect(ics.headers['content-type']).toMatch(/^text\/calendar/);
    expect(ics.text).toContain(`UID:${live.id}@webwrightacademy.com`);

    expect((await b.post(`/v1/learn/live/${live.id}/token`)).body.code).toBe('not_live');

    const studio = await host.post(`/v1/admin/live-classes/${live.id}/studio-token`);
    expect(studio.status).toBe(200);
    expect(calls).toContain(`ensure:${live.roomName}`);
    const hostGrant = jwtClaims(studio.body.token);
    expect(hostGrant).toMatchObject({
      sub: `a:${hostId}`,
      video: { room: live.roomName, canPublish: true, roomAdmin: true },
    });
    expect((await host.post(`/v1/admin/live-classes/${live.id}/go-live`)).body.status).toBe('LIVE');

    const token = await b.post(`/v1/learn/live/${live.id}/token`);
    expect(token.status).toBe(200);
    expect(token.body).toMatchObject({
      url: 'ws://livekit.test',
      watermark: { name: STUDENT.fullName, mobile: '98XXXXX001' },
    });
    const grant = jwtClaims(token.body.token);
    expect(grant.name).toBe('Aditi R.');
    expect(grant.video).toMatchObject({
      room: live.roomName,
      roomJoin: true,
      canSubscribe: true,
      canPublish: false,
      canPublishData: false,
      hidden: true,
    });
  });

  it('only the host or a Super Admin can run the studio', async () => {
    const { b: host } = await faculty();
    const live = await scheduleClass(host);
    const { b: otherHost } = await staff('Second Faculty', ['live.host', 'live.moderate']);
    expect((await otherHost.post(`/v1/admin/live-classes/${live.id}/studio-token`)).body.code).toBe(
      'not_host',
    );
    const { b: superAdmin } = await staff('Super Admin', ['*']);
    expect((await superAdmin.post(`/v1/admin/live-classes/${live.id}/studio-token`)).status).toBe(
      200,
    );
  });
});

describe('attendance from LiveKit webhooks, and analytics', () => {
  it('verifies the signature, ignores duplicates, and computes viewers and minutes', async () => {
    const { b: host } = await faculty();
    const live = await scheduleClass(host);
    await host.post(`/v1/admin/live-classes/${live.id}/go-live`);
    const { user: a } = await student();
    const { user: c } = await student('second@example.com', '98200 00006');
    const t0 = new Date(now);

    const forged = await livekitWebhook(
      participant('participant_joined', live.roomName, a.id, t0),
      'wrong-secret-0123456789abcdef-xyz',
    );
    expect(forged.status).toBe(400);

    const joined = participant('participant_joined', live.roomName, a.id, t0);
    expect((await livekitWebhook(joined)).body.status).toBe('joined');
    expect((await livekitWebhook(joined)).body.status).toBe('duplicate');
    await livekitWebhook(
      participant('participant_joined', live.roomName, c.id, new Date(now + 10 * 60_000)),
    );
    await livekitWebhook(
      participant('participant_left', live.roomName, c.id, new Date(now + 30 * 60_000)),
    );
    // The host's own connection is not attendance.
    await livekitWebhook({
      id: 'EV_host',
      event: 'participant_joined',
      room: { name: live.roomName },
      participant: { identity: 'a:host' },
      createdAt: seconds(t0),
    });

    now += 60 * 60_000;
    const during = await host.get(`/v1/admin/live-classes/${live.id}/analytics`);
    expect(during.body).toMatchObject({ uniqueViewers: 2, peakConcurrent: 2, viewersNow: 1 });

    expect((await host.post(`/v1/admin/live-classes/${live.id}/end`)).body).toMatchObject({
      status: 'ENDED',
      uniqueViewers: 2,
      peakConcurrentViewers: 2,
    });
    expect(calls).toContain(`delete:${live.roomName}`);
    const after = await host.get(`/v1/admin/live-classes/${live.id}/analytics`);
    expect(after.body.averageMinutes).toBe(40); // (60 + 20) / 2
    expect(after.body.students.map((s: { minutes: number }) => s.minutes)).toEqual([60, 20]);

    const csv = await host.get(`/v1/admin/live-classes/${live.id}/attendance.csv`);
    expect(csv.text).toContain(`${STUDENT.fullName},${STUDENT.email},60.0,1`);
  });
});

describe('live chat (SPEC §2.9)', () => {
  async function setup() {
    const { b: host } = await faculty();
    const live = await scheduleClass(host);
    const { b, user } = await student();
    const staffSocket = await connect(
      (await host.post(`/v1/admin/live-classes/${live.id}/chat-ticket`)).body.ticket,
    );
    const studentSocket = await connect(
      (await b.post(`/v1/learn/live/${live.id}/chat-ticket`)).body.ticket,
    );
    return { host, live, b, user, staff: staffSocket, student: studentSocket };
  }

  it('connects with a one-time ticket and opens for students when the class is live', async () => {
    const { host, live, b, student: s } = await setup();
    expect(s.init).toMatchObject({
      me: { canModerate: false, muted: null },
      state: { status: 'SCHEDULED' },
    });

    const ticket = (await b.post(`/v1/learn/live/${live.id}/chat-ticket`)).body.ticket as string;
    await connect(ticket);
    await expect(connect(ticket)).rejects.toThrow('invalid_ticket');

    expect((await send(s.socket, 'Hello')).code).toBe('not_live');
    // Going live reaches open class pages at once, without waiting for a poll.
    const wentLive = next<{ status: string }>(s.socket, 'state');
    await host.post(`/v1/admin/live-classes/${live.id}/go-live`);
    expect((await wentLive).status).toBe('LIVE');
    expect((await send(s.socket, 'Hello')).ok).toBe(true);
  });

  it('broadcasts messages, limits students to one per 3 seconds and 500 characters, and masks blocked words', async () => {
    const { host, live, staff: st, student: s } = await setup();
    await host.post(`/v1/admin/live-classes/${live.id}/go-live`);

    const received = next<{ body: string; author: { name: string; role: string } }>(
      st.socket,
      'message:new',
    );
    expect((await send(s.socket, 'Does a closure keep its variables alive?')).ok).toBe(true);
    expect(await received).toMatchObject({
      body: 'Does a closure keep its variables alive?',
      author: { name: 'Aditi R.', role: 'student' },
    });

    expect(await send(s.socket, 'Again')).toMatchObject({ ok: false, code: 'too_fast' });
    await clearChatLimits();
    expect(await send(s.socket, 'x'.repeat(501))).toMatchObject({
      ok: false,
      code: 'invalid_message',
    });
    const masked = next<{ body: string }>(st.socket, 'message:new');
    await send(s.socket, 'This is shit');
    expect((await masked).body).toBe('This is s•••');

    // Staff messages carry a badge and are not throttled.
    const fromStaff = next<{ author: { badge: string; role: string } }>(s.socket, 'message:new');
    expect((await send(st.socket, 'Yes — see the closures lecture.')).ok).toBe(true);
    expect((await fromStaff).author).toMatchObject({ role: 'faculty', badge: 'Faculty' });
    expect((await send(st.socket, 'And the event loop lecture for async code.')).ok).toBe(true);
  });

  it('applies slow mode and chat lock', async () => {
    const { host, live, student: s } = await setup();
    await host.post(`/v1/admin/live-classes/${live.id}/go-live`);
    const state = next<{ slowModeSeconds: number }>(s.socket, 'state');
    await host.post(`/v1/admin/live-classes/${live.id}/slow-mode`, { seconds: 30 });
    expect((await state).slowModeSeconds).toBe(30);
    await send(s.socket, 'First');
    const slow = await send(s.socket, 'Second');
    expect(slow.code).toBe('too_fast');
    expect(slow.message).toMatch(/every 30 seconds/);

    await clearChatLimits();
    await host.post(`/v1/admin/live-classes/${live.id}/lock`, { locked: true });
    expect((await send(s.socket, 'Locked?')).code).toBe('chat_locked');
  });

  it('mutes for the session or permanently, and unmutes', async () => {
    const { host, live, b, user, student: s } = await setup();
    await host.post(`/v1/admin/live-classes/${live.id}/go-live`);
    const muted = next<{ message: string }>(s.socket, 'you:muted');
    await host.post(`/v1/admin/live-classes/${live.id}/mute`, {
      userId: user.id,
      scope: 'SESSION',
    });
    expect((await muted).message).toBe('You have been muted by the moderator.');
    expect(await send(s.socket, 'Can I speak?')).toMatchObject({ ok: false, code: 'muted' });

    await host.post(`/v1/admin/live-classes/${live.id}/unmute`, { userId: user.id });
    expect((await send(s.socket, 'Thank you')).ok).toBe(true);

    // A permanent mute follows the student into every other class.
    await clearChatLimits();
    await host.post(`/v1/admin/live-classes/${live.id}/mute`, {
      userId: user.id,
      scope: 'PERMANENT',
    });
    const other = await scheduleClass(host, 120, 'Debugging async JavaScript');
    await host.post(`/v1/admin/live-classes/${other.id}/go-live`);
    const elsewhere = await connect(
      (await b.post(`/v1/learn/live/${other.id}/chat-ticket`)).body.ticket,
    );
    expect(elsewhere.init).toMatchObject({ me: { muted: 'PERMANENT' } });
    expect(await send(elsewhere.socket, 'Hello')).toMatchObject({ ok: false, code: 'muted' });
    expect(
      (await h.prisma.moderationAction.findMany({ orderBy: { createdAt: 'asc' } })).map(
        (m) => m.type,
      ),
    ).toEqual(['MUTE', 'UNMUTE', 'MUTE']);
  });

  it('pins only staff messages, deletes messages, and exports the transcript', async () => {
    const { host, live, staff: st, student: s } = await setup();
    await host.post(`/v1/admin/live-classes/${live.id}/go-live`);
    await send(s.socket, 'A question from a student');
    await send(st.socket, 'Reading list: Rules 1 and 3(b).');
    const [studentMsg, staffMsg] = await h.prisma.chatMessage.findMany({
      orderBy: { createdAt: 'asc' },
    });

    expect(
      (await host.post(`/v1/admin/live-classes/${live.id}/messages/${studentMsg!.id}/pin`)).body
        .code,
    ).toBe('not_pinnable');
    const pinned = next<{ id: string }>(s.socket, 'message:pinned');
    expect(
      (await host.post(`/v1/admin/live-classes/${live.id}/messages/${staffMsg!.id}/pin`)).status,
    ).toBe(200);
    expect((await pinned).id).toBe(staffMsg!.id);

    const deleted = next<{ id: string }>(s.socket, 'message:deleted');
    await host.post(`/v1/admin/live-classes/${live.id}/messages/${studentMsg!.id}/delete`);
    expect((await deleted).id).toBe(studentMsg!.id);

    const csv = await host.get(`/v1/admin/live-classes/${live.id}/chat.csv`);
    expect(csv.text).toContain('A question from a student');
    expect(csv.text).toMatch(/Deleted \d{4}-\d{2}-\d{2}/);
    expect(csv.text).toContain('Faculty');
  });

  it('removes a student from the class: disconnected, no new token or ticket (D7)', async () => {
    const { host, live, b, user, student: s } = await setup();
    await host.post(`/v1/admin/live-classes/${live.id}/go-live`);
    const removed = next<{ message: string }>(s.socket, 'you:removed');
    const disconnected = next(s.socket, 'disconnect');
    await host.post(`/v1/admin/live-classes/${live.id}/remove`, {
      userId: user.id,
      reason: 'Disruptive',
    });
    expect((await removed).message).toMatch(/removed from this class/);
    await disconnected;
    expect(calls).toContain(`remove:u:${user.id}`);
    expect((await b.post(`/v1/learn/live/${live.id}/token`)).body.code).toBe('removed');
    expect((await b.post(`/v1/learn/live/${live.id}/chat-ticket`)).body.code).toBe('removed');
    expect((await b.get(`/v1/learn/live/${live.id}`)).body.removed).toBe(true);
  });

  it('moderation needs the moderate permission', async () => {
    const { live, user } = await setup();
    const { b: viewer } = await staff('Accounts', ['payments.read']);
    expect(
      (
        await viewer.post(`/v1/admin/live-classes/${live.id}/mute`, {
          userId: user.id,
          scope: 'SESSION',
        })
      ).status,
    ).toBe(403);
  });
});

describe('recording (Egress) and attaching it as a sub-chapter', () => {
  it('records to private storage, finishes on the egress webhook, and attaches as an optional draft', async () => {
    const { b: host } = await faculty();
    const live = await scheduleClass(host);
    expect((await host.post(`/v1/admin/live-classes/${live.id}/recording/start`)).body.code).toBe(
      'not_live',
    );
    await host.post(`/v1/admin/live-classes/${live.id}/go-live`);
    expect(
      (await host.post(`/v1/admin/live-classes/${live.id}/recording/start`)).body.recordingStatus,
    ).toBe('RECORDING');
    const record = calls.find((c) => c.startsWith('record:'))!;
    expect(record).toMatch(new RegExp(`^record:recordings/${live.id}/.+\\.mp4$`));

    now += 75 * 60_000;
    await host.post(`/v1/admin/live-classes/${live.id}/end`);
    expect(calls).toContain('stop:EG_test123');

    const ended = await livekitWebhook({
      id: 'EV_egress',
      event: 'egress_ended',
      egressInfo: {
        egressId: 'EG_test123',
        roomName: live.roomName,
        status: 'EGRESS_COMPLETE',
        fileResults: [{ filename: record.slice(7), duration: String(4_500n * 1_000_000_000n) }],
      },
      createdAt: seconds(new Date(now)),
    });
    expect(ended.body.status).toBe('recording_ready');

    const attach = await host.post(`/v1/admin/live-classes/${live.id}/recording/attach`, {
      chapterId,
      title: 'Live class recording: React state',
      source: 'recording-file',
    });
    expect(attach.status, JSON.stringify(attach.body)).toBe(201);
    const sub = await h.prisma.subChapter.findUniqueOrThrow({
      where: { id: attach.body.subChapterId },
      include: { video: true },
    });
    expect(sub).toMatchObject({ kind: 'LIVE_RECORDING', isRequired: false, status: 'DRAFT' });
    expect(sub.video).toMatchObject({
      provider: 'DEV_LOCAL',
      externalId: record.slice(7),
      durationSec: 4500,
    });
    expect(
      (await h.prisma.liveClass.findUniqueOrThrow({ where: { id: live.id } })).recordingStatus,
    ).toBe('ATTACHED');
  });

  it('a VdoCipher recording needs its video id', async () => {
    const { b: host } = await faculty();
    const live = await scheduleClass(host);
    const res = await host.post(`/v1/admin/live-classes/${live.id}/recording/attach`, {
      chapterId,
      title: 'Recording',
      source: 'vdocipher',
    });
    expect(res.status).toBe(400);
    expect(res.body.fieldErrors.vdocipherVideoId).toBeDefined();
  });
});
