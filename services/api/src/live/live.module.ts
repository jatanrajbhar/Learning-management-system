import { Module } from '@nestjs/common';
import type { ApiEnv } from '@codeforge/validation';
import { AdminAuthModule } from '../admin-auth/admin-auth.module.js';
import { AdminModule } from '../admin/admin.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { CommerceModule } from '../commerce/commerce.module.js';
import { API_ENV } from '../config/env.js';
import { ContentAccessGuard } from '../learn/content-access.guard.js';
import { AdminLiveController } from './admin-live.controller.js';
import { ChatGateway } from './chat.gateway.js';
import { ChatService } from './chat.service.js';
import { LearnLiveController } from './learn-live.controller.js';
import { LiveEvents } from './live-events.js';
import { LiveService } from './live.service.js';
import { LiveKitWebhookController } from './livekit-webhook.controller.js';
import { createLiveKitGateway, LIVEKIT_GATEWAY, LiveKitService } from './livekit.service.js';

/** Live classes and chat (SPEC §2.8, §2.9). */
@Module({
  imports: [AuthModule, AdminAuthModule, AdminModule, CommerceModule],
  controllers: [LearnLiveController, AdminLiveController, LiveKitWebhookController],
  providers: [
    {
      provide: LIVEKIT_GATEWAY,
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => createLiveKitGateway(env),
    },
    LiveKitService,
    LiveEvents,
    ChatService,
    ChatGateway,
    LiveService,
    ContentAccessGuard,
  ],
})
export class LiveModule {}
