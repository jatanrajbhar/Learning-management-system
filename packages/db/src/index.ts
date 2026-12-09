import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';

export * from './generated/prisma/client.js';

/**
 * Prisma 7 connects through a driver adapter (node-postgres).
 *
 * With `caCert` (hosted databases such as Supabase) the connection is encrypted and the server
 * certificate is checked against that authority. Leave `sslmode` out of the URL in that case:
 * node-postgres lets the URL's sslmode override these settings.
 */
export function createPrismaAdapter(connectionString: string, caCert?: string) {
  return new PrismaPg({
    connectionString,
    ...(caCert ? { ssl: { ca: caCert, rejectUnauthorized: true } } : {}),
  });
}

export interface CreatePrismaClientOptions {
  connectionString: string;
  /** PEM certificate of the database's certificate authority, for a verified TLS connection. */
  caCert?: string;
  /** Log SQL queries (development only). */
  logQueries?: boolean;
}

/**
 * Standalone client for scripts (seed, jobs). The API uses PrismaService, which extends
 * PrismaClient with the same adapter. The three Next.js apps never import this package —
 * all data goes through services/api.
 */
export function createPrismaClient({
  connectionString,
  caCert,
  logQueries = false,
}: CreatePrismaClientOptions) {
  return new PrismaClient({
    adapter: createPrismaAdapter(connectionString, caCert),
    log: logQueries ? ['query', 'warn', 'error'] : ['warn', 'error'],
  });
}

export type DbClient = ReturnType<typeof createPrismaClient>;
