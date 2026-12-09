import { Injectable, type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { ApiError } from './api-error.js';

/**
 * Validates a request body with a shared @codeforge/validation schema.
 * Usage: @Body(new ZodPipe(loginSchema)) body: z.output<typeof loginSchema>
 */
@Injectable()
export class ZodPipe<T extends z.ZodType> implements PipeTransform<unknown, z.output<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.output<T> {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    const fieldErrors: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join('.') || '_form';
      fieldErrors[key] ??= issue.message;
    }
    throw ApiError.badRequest(
      'validation_failed',
      'Please correct the highlighted fields.',
      fieldErrors,
    );
  }
}
