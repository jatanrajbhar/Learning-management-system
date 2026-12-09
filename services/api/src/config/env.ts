import { config } from 'dotenv';
import {
  apiEnvSchema,
  assertPaymentConfig,
  assertProductionSafe,
  formatEnvError,
  type ApiEnv,
} from '@codeforge/validation';

/** Injection token for the validated environment. */
export const API_ENV = Symbol('API_ENV');

let cached: ApiEnv | undefined;

/**
 * Load services/api/.env (if present), validate it with zod and refuse unsafe production
 * settings. Exits the process with a readable list of problems instead of failing later.
 * Automated tests (NODE_ENV=test) never read .env, so local settings cannot change results.
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): ApiEnv {
  if (cached && source === process.env) return cached;
  if (source === process.env && source.NODE_ENV !== 'test') config({ path: '.env', quiet: true });

  // Hosting platforms (Railway, Render, Fly) tell the app which port to listen on through PORT.
  const input = !source.API_PORT && source.PORT ? { ...source, API_PORT: source.PORT } : source;
  const parsed = apiEnvSchema.safeParse(input);
  if (!parsed.success) {
    console.error(`Invalid environment for services/api:\n${formatEnvError(parsed.error)}`);
    process.exit(1);
  }
  assertProductionSafe(parsed.data);
  assertPaymentConfig(parsed.data);
  if (source === process.env) cached = parsed.data;
  return parsed.data;
}
