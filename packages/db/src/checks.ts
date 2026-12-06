import type { PrismaClient } from './generated/prisma/client';

export interface IncompleteTrace {
  jobId: string;
  type: string;
  status: string;
  problem: 'NO_TRACE' | 'TRACE_FIELDS_MISSING';
}

/**
 * Control query of M1.13 acceptance (docs/06 §2, CLAUDE.md rule 11): every AI job finished since
 * `since` that delivered a result (SUCCEEDED or NEEDS_REVIEW) has a trace, and every trace of an
 * AI job has its versions, QC results and verdict. A FAILED job may have no
 * attempt at all (input rejected before any provider call), so only its traces are checked.
 * Input hashes may be empty: a job without reference images (model creation) has none.
 * Run in CI on test data (`pnpm db:check-traces`) and on staging (M1.12).
 */
export async function incompleteTraces(db: PrismaClient, since: Date): Promise<IncompleteTrace[]> {
  return db.$queryRaw<IncompleteTrace[]>`
    SELECT j."id" AS "jobId", j."type"::text AS "type", j."status"::text AS "status",
      CASE WHEN NOT EXISTS (SELECT 1 FROM generation_traces t WHERE t."jobId" = j."id")
           THEN 'NO_TRACE' ELSE 'TRACE_FIELDS_MISSING' END AS "problem"
    FROM jobs j
    WHERE j."type" <> 'MEDIA_PROCESS'
      AND j."finishedAt" >= ${since}
      AND j."status" IN ('SUCCEEDED', 'NEEDS_REVIEW', 'FAILED')
      AND (
        (j."status" IN ('SUCCEEDED', 'NEEDS_REVIEW')
          AND NOT EXISTS (SELECT 1 FROM generation_traces t WHERE t."jobId" = j."id"))
        OR EXISTS (
          SELECT 1 FROM generation_traces t WHERE t."jobId" = j."id" AND (
            t."routerConfigVersion" = '' OR t."qcConfigVersion" = '' OR t."workerVersion" = ''
            OR t."adapter" = '' OR t."providerModel" = ''
            OR jsonb_typeof(t."qcResults") <> 'array'
            OR t."finalVerdict" NOT IN ('PASS', 'BORDERLINE', 'FAIL')))
      )
    ORDER BY j."finishedAt" DESC
    LIMIT 200`;
}
