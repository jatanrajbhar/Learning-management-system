import { execSync } from 'node:child_process';
import { resolve } from 'node:path';

/** Creates/migrates the codeforge_test database once per test run. */
export default function setup(): void {
  const databaseUrl =
    process.env.TEST_DATABASE_URL ?? 'postgresql://codeforge:codeforge_local_only@localhost:5440/codeforge_test';
  const dbPackage = resolve(import.meta.dirname, '../../../packages/db');
  try {
    execSync('npx prisma migrate deploy', {
      cwd: dbPackage,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'pipe',
    });
  } catch (error) {
    const output =
      error instanceof Error && 'stderr' in error
        ? String((error as { stderr: unknown }).stderr)
        : '';
    throw new Error(
      `Could not prepare the test database (${databaseUrl}). Is the infrastructure running? Try "docker compose up -d".\n${output}`,
    );
  }
}
