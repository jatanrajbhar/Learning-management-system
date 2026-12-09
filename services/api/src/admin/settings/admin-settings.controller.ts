import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import type { Prisma } from '@codeforge/db';
import { SETTING_DEFAULTS, settingsSchema, type SettingsData } from '@codeforge/validation';
import type { Request } from 'express';
import { AdminAuthGuard, RequirePermissions } from '../../admin-auth/admin-auth.guard.js';
import { isIpAllowed } from '../../admin-auth/ip-allow-list.js';
import { ApiError } from '../../common/api-error.js';
import { clientInfo } from '../../common/http.js';
import { CurrentAdmin, type AdminAuth } from '../../common/request-context.js';
import { ZodPipe } from '../../common/zod.pipe.js';
import { PrismaService } from '../../database/prisma.service.js';
import { SettingsService } from '../../settings/settings.service.js';
import { AuditService } from '../audit.service.js';

/** Seeded placeholders such as "[GSTIN] (placeholder)" are shown as empty fields. */
const real = (value: unknown) =>
  typeof value === 'string' && !/\[|\(placeholder\)/i.test(value) ? value : '';

/** The grouped settings form ↔ the key/value Setting table. */
function toKeyValues(s: SettingsData): Record<string, Prisma.InputJsonValue> {
  return {
    'company.legalName': s.company.legalName,
    'company.gstin': s.company.gstin,
    'company.address': s.company.address,
    'company.stateCode': s.company.stateCode,
    'company.isPlaceholder': false,
    'company.grievanceOfficer': s.grievanceOfficer,
    'gst.sacCode': s.gst.sacCode,
    'gst.rateBps': s.gst.rateBps,
    'quiz.failuresBeforeRewatch': s.quiz.failuresBeforeRewatch,
    'playback.maxSpeed': s.playback.maxSpeed,
    'playback.pauseOnHiddenTab': s.playback.pauseOnHiddenTab,
    'auth.maxActiveSessions': s.auth.maxActiveSessions,
    'security.adminIpAllowList': s.security.adminIpAllowList,
    'certificate.signatoryName': s.certificate.signatoryName,
    'certificate.signatoryTitle': s.certificate.signatoryTitle,
    'chat.blockedWords': s.chat.blockedWords,
  };
}

/** Company, GST, quiz, playback, sign-in and security settings (SPEC §3 Settings). */
@Controller('admin/settings')
@UseGuards(AdminAuthGuard)
export class AdminSettingsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermissions('settings.write')
  async get() {
    const rows = await this.prisma.setting.findMany();
    const v = Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, unknown>;
    const officer = (v['company.grievanceOfficer'] ?? {}) as Record<string, unknown>;
    const updated = rows.reduce<Date | null>(
      (max, r) => (!max || r.updatedAt > max ? r.updatedAt : max),
      null,
    );
    return {
      updatedAt: updated,
      isPlaceholder: v['company.isPlaceholder'] !== false,
      values: {
        company: {
          legalName: real(v['company.legalName']),
          gstin: real(v['company.gstin']),
          address: real(v['company.address']),
          stateCode: (v['company.stateCode'] as string) ?? '',
        },
        grievanceOfficer: {
          name: real(officer.name),
          email: real(officer.email),
          phone: real(officer.phone),
        },
        gst: {
          sacCode: (v['gst.sacCode'] as string) ?? SETTING_DEFAULTS['gst.sacCode'],
          rateBps: (v['gst.rateBps'] as number) ?? SETTING_DEFAULTS['gst.rateBps'],
        },
        quiz: {
          failuresBeforeRewatch:
            (v['quiz.failuresBeforeRewatch'] as number) ??
            SETTING_DEFAULTS['quiz.failuresBeforeRewatch'],
        },
        playback: {
          maxSpeed: (v['playback.maxSpeed'] as number) ?? SETTING_DEFAULTS['playback.maxSpeed'],
          pauseOnHiddenTab:
            (v['playback.pauseOnHiddenTab'] as boolean) ??
            SETTING_DEFAULTS['playback.pauseOnHiddenTab'],
        },
        auth: {
          maxActiveSessions:
            (v['auth.maxActiveSessions'] as number) ?? SETTING_DEFAULTS['auth.maxActiveSessions'],
        },
        security: { adminIpAllowList: (v['security.adminIpAllowList'] as string[]) ?? [] },
        certificate: {
          signatoryName: real(v['certificate.signatoryName']),
          signatoryTitle: real(v['certificate.signatoryTitle']),
        },
        chat: { blockedWords: (v['chat.blockedWords'] as string[]) ?? [] },
      },
    };
  }

  @Put()
  @RequirePermissions('settings.write')
  async save(
    @Body(new ZodPipe(settingsSchema)) body: SettingsData,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    // Never let an admin lock themselves out of the panel.
    const ip = clientInfo(req).ip;
    if (!isIpAllowed(ip, body.security.adminIpAllowList)) {
      throw ApiError.badRequest(
        'would_lock_out',
        `Your current address (${ip}) is not in the allow-list, so saving it would sign you out. Add it first.`,
        { 'security.adminIpAllowList': `Include your current address, ${ip}.` },
      );
    }
    const before = await this.get();
    const entries = Object.entries(toKeyValues(body));
    await this.prisma.$transaction(
      entries.map(([key, value]) =>
        this.prisma.setting.upsert({
          where: { key },
          create: { key, value, updatedByAdminId: auth.admin.id },
          update: { value, updatedByAdminId: auth.admin.id },
        }),
      ),
    );
    this.settings.invalidate();
    const after = await this.get();
    await this.audit.record(auth, req, {
      action: 'settings.update',
      entityType: 'Setting',
      before: before.values,
      after: after.values,
    });
    return after;
  }
}
