import { ParseUUIDPipe } from '@nestjs/common';
import { ApiError } from '../../common/api-error.js';

/** Route ids must be UUIDs; anything else is a plain 404. */
export const uuidParam = new ParseUUIDPipe({
  exceptionFactory: () => new ApiError(404, 'not_found', 'Not found.'),
});
