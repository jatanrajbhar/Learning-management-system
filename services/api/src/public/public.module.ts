import { Module } from '@nestjs/common';
import { CommerceModule } from '../commerce/commerce.module.js';
import { EnquiryService } from './enquiry.service.js';
import { PublicContentService } from './public-content.service.js';
import { PublicController } from './public.controller.js';

@Module({
  imports: [CommerceModule],
  controllers: [PublicController],
  providers: [PublicContentService, EnquiryService],
})
export class PublicModule {}
