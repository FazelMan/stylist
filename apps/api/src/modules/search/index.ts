// Public surface of the search module (CLAUDE.md rule 2).
export { SearchModule } from './search.module';
export { SearchService } from './search.service';
export { SearchIndexer, type SearchDoc } from './search-indexer.service';
export { VisualSearchService } from './visual-search.service';
export { parseQuery } from './query-parser';
export { canonicalText } from './canonical';
export { childRequest } from './child-request';
