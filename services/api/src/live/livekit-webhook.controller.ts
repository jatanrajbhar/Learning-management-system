import { Controller, Headers, HttpCode, Post, Req, type RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { SkipCsrf } from '../common/csrf.guard.js';
import { LiveService } from './live.service.js';

/** LiveKit → API: attendance and recording events, signed with the API secret (JWT). */
@Controller('webhooks')
export class LiveKitWebhookController {
  constructor(private readonly live: LiveService) {}

  @Post('livekit')
  @SkipCsrf()
  @HttpCode(200)
  receive(@Req() req: RawBodyRequest<Request>, @Headers('authorization') auth: string | undefined) {
    return this.live.handleWebhook(req.rawBody?.toString('utf8'), auth);
  }
}
