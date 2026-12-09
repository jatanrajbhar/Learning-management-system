import { Global, Module } from '@nestjs/common';
import { VideoProviderService } from './video-provider.service.js';

@Global()
@Module({ providers: [VideoProviderService], exports: [VideoProviderService] })
export class VideoModule {}
