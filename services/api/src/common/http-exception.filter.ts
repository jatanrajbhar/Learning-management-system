import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { ApiErrorBody } from '@codeforge/validation';
import type { Response } from 'express';

const DEFAULT_CODES: Record<number, string> = {
  400: 'bad_request',
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_found',
  405: 'method_not_allowed',
  409: 'conflict',
  413: 'payload_too_large',
  429: 'rate_limited',
};

/** Normalises every error to ApiErrorBody and never leaks internals on 500s. */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ApiExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const raw = exception.getResponse();
      let body: ApiErrorBody;
      if (typeof raw === 'object' && raw !== null && 'code' in raw && 'message' in raw) {
        body = raw as ApiErrorBody;
      } else {
        const message =
          typeof raw === 'string'
            ? raw
            : typeof raw === 'object' && raw !== null && 'message' in raw
              ? String((raw as { message: unknown }).message)
              : exception.message;
        body = { statusCode: status, code: DEFAULT_CODES[status] ?? 'error', message };
      }
      if (status === HttpStatus.TOO_MANY_REQUESTS && body.retryAfterSeconds) {
        res.setHeader('Retry-After', String(body.retryAfterSeconds));
      }
      res.status(status).json(body);
      return;
    }

    this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    const body: ApiErrorBody = {
      statusCode: 500,
      code: 'internal_error',
      message: 'Something went wrong on our side. Please try again.',
    };
    res.status(500).json(body);
  }
}
