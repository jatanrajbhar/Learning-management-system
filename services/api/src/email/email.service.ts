import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { ApiEnv } from '@codeforge/validation';
import { Queue, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { API_ENV } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import { EMAIL_PROVIDER, type EmailProvider, type OutgoingEmail } from './email.provider.js';
import { templates, type TemplateData, type TemplateName } from './templates.js';

/** A file in private storage to attach (keys, not bytes, travel through the queue). */
export interface StoredAttachment {
  filename: string;
  contentType: string;
  storageKey: string;
}

interface EmailJob extends Omit<OutgoingEmail, 'attachments'> {
  emailLogId: string;
  attachments?: StoredAttachment[];
}

const QUEUE = 'email';

/**
 * Sends transactional email. Every message gets an EmailLog row. In "queue" mode delivery runs
 * on a BullMQ worker with retries so a slow or failing provider never blocks a request (and the
 * forgot-password response time does not depend on whether the account exists).
 */
@Injectable()
export class EmailService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailService.name);
  private queue?: Queue<EmailJob>;
  private worker?: Worker<EmailJob>;
  private connections: Redis[] = [];

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    @Inject(EMAIL_PROVIDER) private readonly provider: EmailProvider,
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  onModuleInit(): void {
    if (this.env.EMAIL_DELIVERY !== 'queue') return;
    const connection = () => {
      // BullMQ requires maxRetriesPerRequest: null on its connections.
      const redis = new Redis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
      this.connections.push(redis);
      return redis;
    };
    this.queue = new Queue<EmailJob>(QUEUE, { connection: connection() });
    this.worker = new Worker<EmailJob>(QUEUE, (job: Job<EmailJob>) => this.deliver(job.data), {
      connection: connection(),
      concurrency: 5,
    });
    this.worker.on('failed', (job, error) =>
      this.logger.warn(
        `Email job ${job?.id} failed (attempt ${job?.attemptsMade}): ${error.message}`,
      ),
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
    await Promise.all(this.connections.map((c) => c.quit().catch(() => undefined)));
  }

  /** Queues (or sends) an email and returns its EmailLog id. */
  async send<N extends TemplateName>(
    to: string,
    template: N,
    data: TemplateData<N>,
    options: { attachments?: StoredAttachment[] } = {},
  ): Promise<string> {
    const render = templates[template] as (d: TemplateData<N>) => ReturnType<(typeof templates)[N]>;
    const rendered = render(data);
    const log = await this.prisma.emailLog.create({
      data: { to, templateKey: template, subject: rendered.subject, provider: this.provider.name },
    });
    const job: EmailJob = { emailLogId: log.id, to, ...rendered, attachments: options.attachments };

    if (this.queue) {
      await this.queue.add('send', job, {
        attempts: 5,
        backoff: { type: 'exponential', delay: 10_000 },
        removeOnComplete: 1000,
        removeOnFail: 5000,
      });
      return log.id;
    }
    try {
      await this.deliver(job);
    } catch (error) {
      // Inline mode: record the failure but do not fail the user's request.
      this.logger.error(`Email to ${to} failed: ${error instanceof Error ? error.message : error}`);
    }
    return log.id;
  }

  private async deliver({ emailLogId, attachments, ...message }: EmailJob): Promise<void> {
    try {
      const files = await Promise.all(
        (attachments ?? []).map(async (a) => ({
          filename: a.filename,
          contentType: a.contentType,
          content: await this.storage.getBuffer(a.storageKey),
        })),
      );
      const { messageId } = await this.provider.send(
        files.length ? { ...message, attachments: files } : message,
      );
      await this.prisma.emailLog.update({
        where: { id: emailLogId },
        data: {
          status: 'SENT',
          sentAt: new Date(),
          providerMessageId: messageId ?? null,
          error: null,
        },
      });
    } catch (error) {
      await this.prisma.emailLog.update({
        where: { id: emailLogId },
        data: {
          status: 'FAILED',
          error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
        },
      });
      throw error;
    }
  }
}
