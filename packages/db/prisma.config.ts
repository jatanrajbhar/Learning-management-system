import { config } from 'dotenv';
import { defineConfig, env } from 'prisma/config';

// Prisma 7 does not load .env files itself.
config({ path: '.env', quiet: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});
