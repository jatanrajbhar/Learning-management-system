import type { Prisma } from '@codeforge/db';

/**
 * Next number in a consecutive series (invoices and credit notes per financial year, order
 * references per year). One upsert statement takes a row lock that is held until the surrounding
 * transaction ends, so two payments can never get the same number, and a rolled-back
 * transaction gives its number back: the series has no gaps.
 */
export async function nextInSeries(
  tx: Prisma.TransactionClient,
  series: string,
  period: string,
): Promise<number> {
  const rows = await tx.$queryRaw<{ n: number }[]>`
    INSERT INTO "SequenceCounter" ("series", "period", "nextNumber")
    VALUES (${series}, ${period}, 2)
    ON CONFLICT ("series", "period")
    DO UPDATE SET "nextNumber" = "SequenceCounter"."nextNumber" + 1
    RETURNING "nextNumber" - 1 AS n`;
  return Number(rows[0]!.n);
}
