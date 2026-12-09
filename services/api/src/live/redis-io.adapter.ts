import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import type { ApiEnv } from '@codeforge/validation';
import { Redis } from 'ioredis';
import type { Server, ServerOptions } from 'socket.io';

/**
 * Socket.IO over Redis pub/sub (SPEC §2.9), so chat works across several API instances.
 * Browsers connect straight to the API from the three frontends' origins only.
 */
export class RedisIoAdapter extends IoAdapter {
  private adapter?: ReturnType<typeof createAdapter>;
  private clients: Redis[] = [];

  constructor(
    app: INestApplicationContext,
    private readonly env: ApiEnv,
  ) {
    super(app);
  }

  async connect(): Promise<void> {
    const pub = new Redis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
    const sub = pub.duplicate();
    this.clients = [pub, sub];
    // Subscribe only once both connections are up, so a quick shutdown never leaves a
    // subscription in flight on a closing connection.
    await Promise.all(
      this.clients.map((c) =>
        c.status === 'ready'
          ? undefined
          : new Promise<void>((resolve, reject) => {
              c.once('ready', () => resolve());
              c.once('error', reject);
            }),
      ),
    );
    this.adapter = createAdapter(pub, sub, { key: 'codeforge-io' });
  }

  override createIOServer(port: number, options?: ServerOptions): Server {
    const server = super.createIOServer(port, {
      ...options,
      cors: { origin: this.env.CORS_ORIGINS, credentials: false },
      // Chat messages are small; refuse anything large at the transport level.
      maxHttpBufferSize: 16 * 1024,
      pingInterval: 20_000,
    } as ServerOptions) as Server;
    if (this.adapter) server.adapter(this.adapter);
    return server;
  }

  override async close(server: Server): Promise<void> {
    await super.close(server);
    await Promise.all(this.clients.map((c) => c.quit().catch(() => undefined)));
  }
}
