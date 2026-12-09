import { Module, RequestMethod, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AdminAuthModule } from './admin-auth/admin-auth.module.js';
import { AdminModule } from './admin/admin.module.js';
import { AuthModule } from './auth/auth.module.js';
import { ClockModule } from './common/clock.js';
import { CommerceModule } from './commerce/commerce.module.js';
import { CsrfGuard } from './common/csrf.guard.js';
import { ApiExceptionFilter } from './common/http-exception.filter.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { EmailModule } from './email/email.module.js';
import { EngagementModule } from './engagement/engagement.module.js';
import { EngagementControllersModule } from './engagement/engagement-controllers.module.js';
import { AdminInsightsModule } from './admin/students/admin-insights.module.js';
import { HealthModule } from './health/health.module.js';
import { LearnModule } from './learn/learn.module.js';
import { LiveModule } from './live/live.module.js';
import { PublicModule } from './public/public.module.js';
import { RedisModule } from './redis/redis.module.js';
import { PrivacyModule } from './privacy/privacy.module.js';
import { FeedbackModule } from './feedback/feedback.module.js';
import { StudentModule } from './student/student.module.js';
import { PublicRateLimitMiddleware } from './security/public-rate-limit.middleware.js';
import { SecurityModule } from './security/security.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { StorageModule } from './storage/storage.module.js';
import { VideoModule } from './video/video.module.js';

@Module({
  imports: [
    ConfigModule,
    ClockModule,
    DatabaseModule,
    RedisModule,
    SettingsModule,
    SecurityModule,
    EmailModule,
    StorageModule,
    VideoModule,
    EngagementModule,
    HealthModule,
    AuthModule,
    AdminAuthModule,
    PublicModule,
    CommerceModule,
    LearnModule,
    LiveModule,
    AdminModule,
    EngagementControllersModule,
    AdminInsightsModule,
    PrivacyModule,
    FeedbackModule,
    StudentModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
    { provide: APP_GUARD, useClass: CsrfGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(PublicRateLimitMiddleware)
      .forRoutes({ path: 'public/*path', method: RequestMethod.GET });
  }
}
