import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { dataRequestListSchema, dataRequestRejectSchema, dataRequestSchema } from '@codeforge/validation';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { AdminAuthGuard, RequirePermissions } from '../admin-auth/admin-auth.guard.js';
import { AuditService } from '../admin/audit.service.js';
import { uuidParam } from '../admin/common/params.js';
import { StudentAuthGuard } from '../auth/student-auth.guard.js';
import {
  CurrentAdmin,
  CurrentStudent,
  type AdminAuth,
  type StudentAuth,
} from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { RateLimitService } from '../security/rate-limit.service.js';
import { StorageService } from '../storage/storage.service.js';
import { PrivacyService } from './privacy.service.js';

/** LEARN → Account → Your data (SPEC §4 DPDP). */
@Controller('me/data-requests')
@UseGuards(StudentAuthGuard)
export class StudentDataRequestsController {
  constructor(
    private readonly privacy: PrivacyService,
    private readonly storage: StorageService,
    private readonly limits: RateLimitService,
  ) {}

  @Get()
  async list(@CurrentStudent() auth: StudentAuth) {
    return { requests: await this.privacy.listForStudent(auth.user.id) };
  }

  @Post()
  @HttpCode(201)
  async create(
    @Body(new ZodPipe(dataRequestSchema)) body: z.output<typeof dataRequestSchema>,
    @CurrentStudent() auth: StudentAuth,
  ) {
    // Password checks for deletion must not become a guessing oracle.
    await this.limits.enforce(`rl:data-request:${auth.user.id}`, 5, 60 * 60);
    const r = await this.privacy.request(
      auth.user.id,
      body.type,
      body.type === 'DELETE' ? body.password : undefined,
    );
    return { id: r.id, type: r.type, status: r.status };
  }

  @Post(':id/cancel')
  @HttpCode(200)
  async cancel(@Param('id', uuidParam) id: string, @CurrentStudent() auth: StudentAuth) {
    await this.privacy.cancel(auth.user.id, id);
    return { ok: true };
  }

  @Get(':id/download')
  async download(
    @Param('id', uuidParam) id: string,
    @CurrentStudent() auth: StudentAuth,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.privacy.download(auth.user.id, id);
    const bytes = await this.storage.getBuffer(file.key);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(bytes);
  }
}

/** ADMIN → Data requests: the DPDP queue. */
@Controller('admin/data-requests')
@UseGuards(AdminAuthGuard)
export class AdminDataRequestsController {
  constructor(
    private readonly privacy: PrivacyService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermissions('students.read')
  list(@Query(new ZodPipe(dataRequestListSchema)) q: z.output<typeof dataRequestListSchema>) {
    return this.privacy.list(q.status === 'all' ? undefined : q.status);
  }

  /** Export: prepares the file and emails the student. Deletion: erases the account. */
  @Post(':id/complete')
  @RequirePermissions('students.write')
  @HttpCode(200)
  async complete(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const result = await this.privacy.complete(auth.admin.id, id);
    await this.audit.record(auth, req, {
      action: result.type === 'EXPORT' ? 'data_request.export' : 'data_request.delete_account',
      entityType: 'DataRequest',
      entityId: id,
    });
    return result;
  }

  @Post(':id/reject')
  @RequirePermissions('students.write')
  @HttpCode(200)
  async reject(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(dataRequestRejectSchema)) body: z.output<typeof dataRequestRejectSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const result = await this.privacy.reject(auth.admin.id, id, body.reason);
    await this.audit.record(auth, req, {
      action: 'data_request.reject',
      entityType: 'DataRequest',
      entityId: id,
      after: body,
    });
    return result;
  }
}
