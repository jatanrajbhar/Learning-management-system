import { Injectable } from '@nestjs/common';
import type { EnquiryData } from '@codeforge/validation';
import type { ClientInfo } from '../common/http.js';
import { PrismaService } from '../database/prisma.service.js';
import { EmailService } from '../email/email.service.js';
import { RateLimitService } from '../security/rate-limit.service.js';
import { TurnstileService } from '../security/turnstile.service.js';

export function enquiryReference(id: string): string {
  return `ENQ-${id.replace(/-/g, '').slice(-8).toUpperCase()}`;
}

@Injectable()
export class EnquiryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly rateLimits: RateLimitService,
    private readonly turnstile: TurnstileService,
  ) {}

  async create(data: EnquiryData, ctx: ClientInfo) {
    await this.rateLimits.enforce(
      `rl:enquiry:ip:${ctx.ip}`,
      5,
      3600,
      'You have sent several questions in the last hour. Please try again later, or write to support@webwrightacademy.com.',
    );
    await this.rateLimits.enforce(`rl:enquiry:email:${data.email}`, 3, 3600);
    await this.turnstile.assertHuman(data.turnstileToken, ctx.ip);

    const enquiry = await this.prisma.enquiry.create({
      data: {
        name: data.name,
        email: data.email,
        phone: data.phone ?? null,
        profession: data.profession ?? null,
        subject: data.subject,
        message: data.message,
        consentGiven: data.consent,
        sourcePage: data.sourcePage ?? null,
        ipAddress: ctx.ip,
        userAgent: ctx.userAgent ?? null,
      },
    });
    const reference = enquiryReference(enquiry.id);

    await this.email.send(data.email, 'enquiry-received', {
      name: data.name,
      reference,
      subject: data.subject,
      message: data.message,
    });
    await this.prisma.enquiry.update({
      where: { id: enquiry.id },
      data: { acknowledgedAt: new Date() },
    });

    return { received: true, reference };
  }
}
