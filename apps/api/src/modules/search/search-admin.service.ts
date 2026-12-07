import { Inject, Injectable } from '@nestjs/common';
import type { SearchStatus, Synonyms } from '@stylist/contracts';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { FeaturesService } from '../../infra/features.service';
import { PrismaService } from '../../infra/prisma.service';
import { ClustersService } from './clusters.service';
import { OpenSearchClient, OpenSearchError } from './opensearch.client';
import { SearchIndexer } from './search-indexer.service';
import { SynonymsService } from './synonyms.service';

const ack = z.object({}).loose();

/** Console operations on the search index (M2.1). */
@Injectable()
export class SearchAdminService {
  constructor(
    @Inject(OpenSearchClient) private readonly os: OpenSearchClient,
    @Inject(SearchIndexer) private readonly indexer: SearchIndexer,
    @Inject(SynonymsService) private readonly synonyms: SynonymsService,
    @Inject(ClustersService) private readonly clusters: ClustersService,
    @Inject(FeaturesService) private readonly features: FeaturesService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  async status(): Promise<SearchStatus> {
    const [features, outboxPending, pendingCandidates] = await Promise.all([
      this.features.get(),
      this.prisma.unscoped('search status: outbox size (M2.1)').searchOutbox.count(),
      this.clusters.pendingCount(),
    ]);
    let index: string | null = null;
    let documents: number | null = null;
    if (this.os.enabled) {
      try {
        index = await this.indexer.currentIndex();
        documents = index ? await this.indexer.count() : null;
      } catch {
        index = null;
      }
    }
    return { enabled: features.publicSearch, index, documents, outboxPending, pendingCandidates };
  }

  /**
   * Saves the console synonyms and applies them to the live index (close, update the analyzer,
   * open: a second or two without search). Saved only when OpenSearch accepted them.
   */
  async setSynonyms(extra: string[]): Promise<Synonyms> {
    const current = await this.synonyms.view();
    const rules = [...current.base, ...extra];
    if (this.os.enabled) {
      const index = await this.indexer.currentIndex().catch(() => null);
      if (index) {
        try {
          await this.os.request('POST', `/${index}/_close`, ack);
          await this.os.request('PUT', `/${index}/_settings`, ack, {
            analysis: {
              filter: { fa_synonyms: { type: 'synonym_graph', synonyms: rules, lenient: true } },
            },
          });
        } catch (err) {
          if (err instanceof OpenSearchError && err.status === 400) {
            throw new DomainError('SYNONYM_INVALID');
          }
          throw err;
        } finally {
          await this.os.request('POST', `/${index}/_open`, ack).catch(() => undefined);
        }
      }
    }
    return this.synonyms.save(extra);
  }

  reindex(): Promise<{ index: string; documents: number }> {
    if (!this.os.enabled) throw new DomainError('SEARCH_UNAVAILABLE');
    return this.indexer.reindexAll();
  }
}
