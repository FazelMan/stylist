import type { NestExpressApplication } from '@nestjs/platform-express';
import type { PrismaClient } from '@stylist/db';
import { z } from 'zod';
import { SearchIndexer } from '../../src/modules/search';
import { OpenSearchClient } from '../../src/modules/search/opensearch.client';

/**
 * An empty search index for a file that judges ranking or the first page. The integration files
 * share one database and one outbox, in an order that changes from run to run, so the products of
 * the files before this one would fill the results. Their public shops are suspended (each file
 * makes its own; the platform tenant stays DRAFT), the outbox is drained and the index emptied,
 * radar items included.
 */
export async function emptySearchIndex(
  app: NestExpressApplication,
  db: PrismaClient,
): Promise<SearchIndexer> {
  await db.shop.updateMany({ where: { status: 'ACTIVE' }, data: { status: 'SUSPENDED' } });
  const indexer = app.get(SearchIndexer);
  const os = app.get(OpenSearchClient);
  await indexer.ensureIndex();
  while ((await indexer.drain()) > 0) {
    // drain the whole outbox
  }
  await indexer.refresh();
  await os.request(
    'POST',
    `/${os.alias}/_delete_by_query?refresh=true`,
    z.object({ failures: z.array(z.unknown()).length(0) }).loose(),
    { query: { match_all: {} } },
  );
  return indexer;
}
