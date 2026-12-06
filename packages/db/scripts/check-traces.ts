// `pnpm db:check-traces` (M1.13 acceptance): exits 1 when an AI job of the last 7 days lacks a
// complete GenerationTrace. Prints job ids and the problem only (no personal data).
import { createPrismaClient, incompleteTraces } from '../src';

async function main(): Promise<number> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');
  const days = Number(process.env.CHECK_TRACES_DAYS ?? '7');
  const db = createPrismaClient(url);
  try {
    const rows = await incompleteTraces(db, new Date(Date.now() - days * 86_400_000));
    for (const r of rows) process.stdout.write(`${JSON.stringify(r)}\n`);
    process.stdout.write(
      `${JSON.stringify({ msg: 'check-traces', days, incomplete: rows.length })}\n`,
    );
    return rows.length === 0 ? 0 : 1;
  } finally {
    await db.$disconnect();
  }
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(2);
  },
);
