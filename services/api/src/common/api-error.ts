import { HttpException, HttpStatus } from '@nestjs/common';
import type { ApiErrorBody } from '@codeforge/validation';

/**
 * Every error the API returns has the ApiErrorBody shape: a stable `code` for the frontend,
 * a plain-English `message` safe to show, and optional `fieldErrors`.
 */
export class ApiError extends HttpException {
  constructor(
    status: HttpStatus,
    code: string,
    message: string,
    extra: Pick<ApiErrorBody, 'fieldErrors' | 'retryAfterSeconds'> = {},
  ) {
    const body: ApiErrorBody = { statusCode: status, code, message, ...extra };
    super(body, status);
  }

  static badRequest(code: string, message: string, fieldErrors?: Record<string, string>) {
    return new ApiError(HttpStatus.BAD_REQUEST, code, message, fieldErrors ? { fieldErrors } : {});
  }
  static unauthorized(code = 'unauthenticated', message = 'Please sign in to continue.') {
    return new ApiError(HttpStatus.UNAUTHORIZED, code, message);
  }
  static forbidden(code = 'forbidden', message = 'You do not have permission to do that.') {
    return new ApiError(HttpStatus.FORBIDDEN, code, message);
  }
  static conflict(code: string, message: string, fieldErrors?: Record<string, string>) {
    return new ApiError(HttpStatus.CONFLICT, code, message, fieldErrors ? { fieldErrors } : {});
  }
  static tooManyRequests(retryAfterSeconds: number, message?: string) {
    const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
    return new ApiError(
      HttpStatus.TOO_MANY_REQUESTS,
      'rate_limited',
      message ?? `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      { retryAfterSeconds },
    );
  }
}
