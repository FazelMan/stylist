import { readFileSync } from 'node:fs';
import path from 'node:path';
import { normalizeFa } from '@stylist/contracts';

/** Bump when mappings or analyzers change: a new versioned index is built behind the alias. */
// 2: imageVector (M2.2, ADR 0021); 3: market, title.tr/ar (M3.7); 4: kind, externalUrl, expiresAt
// (radar items in the public search, ADR 0050).
export const INDEX_SCHEMA_VERSION = 4;

/** Dimension of the image vectors (SigLIP base; the worker's FakeEmbedder has the same). */
export const IMAGE_VECTOR_DIMENSION = 768;

/** The versioned synonym file in the repository (M2.1 task 1). */
export function baseSynonyms(): string[] {
  const file = path.join(__dirname, 'synonyms.fa.txt');
  return parseSynonymFile(readFileSync(file, 'utf8'));
}

export function parseSynonymFile(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'))
    .map(normalizeSynonymLine);
}

/** Same normalization as documents and queries, so rules match what the analyzer sees. */
export function normalizeSynonymLine(line: string): string {
  return line
    .split('=>')
    .map((side) =>
      side
        .split(',')
        .map((t) => normalizeFa(t))
        .filter((t) => t.length > 0)
        .join(', '),
    )
    .join(' => ');
}

/**
 * Persian analysis (M2.1 task 1):
 * - char_filter: Arabic ي/ك/ة and hamza forms to Persian, ZWNJ and joiners to a space, Persian and
 *   Arabic digits to ASCII, tatweel removed (same mapping as `normalizeFa`);
 * - tokens: lowercase, `arabic_normalization` and `persian_normalization` (diacritics), light
 *   `persian_stem` (plural «ها»);
 * - search time only: `synonym_graph` from the versioned file plus console additions (multi-word
 *   rules need the graph filter at query time).
 */
export function indexBody(synonyms: string[]): Record<string, unknown> {
  const digits = Array.from('۰۱۲۳۴۵۶۷۸۹').map((d, i) => `${d}=>${String(i)}`);
  const arabicDigits = Array.from('٠١٢٣٤٥٦٧٨٩').map((d, i) => `${d}=>${String(i)}`);
  return {
    settings: {
      number_of_shards: 1,
      number_of_replicas: 0,
      refresh_interval: '1s',
      knn: true,
      analysis: {
        char_filter: {
          fa_chars: {
            type: 'mapping',
            mappings: [
              'ي=>ی',
              'ى=>ی',
              'ك=>ک',
              'ة=>ه',
              'أ=>ا',
              'إ=>ا',
              'ٱ=>ا',
              'ؤ=>و',
              'ـ=>',
              '\\u200C=>\\u0020',
              '\\u200D=>\\u0020',
              '\\u00A0=>\\u0020',
              ...digits,
              ...arabicDigits,
            ],
          },
        },
        filter: {
          fa_synonyms: { type: 'synonym_graph', synonyms, lenient: true },
        },
        analyzer: {
          fa_index: {
            type: 'custom',
            char_filter: ['fa_chars'],
            tokenizer: 'standard',
            filter: ['lowercase', 'decimal_digit', 'arabic_normalization', 'persian_normalization'],
          },
          fa_search: {
            type: 'custom',
            char_filter: ['fa_chars'],
            tokenizer: 'standard',
            filter: [
              'lowercase',
              'decimal_digit',
              'arabic_normalization',
              'persian_normalization',
              'fa_synonyms',
            ],
          },
          fa_stem_index: {
            type: 'custom',
            char_filter: ['fa_chars'],
            tokenizer: 'standard',
            filter: [
              'lowercase',
              'decimal_digit',
              'arabic_normalization',
              'persian_normalization',
              'persian_stem',
            ],
          },
          fa_stem_search: {
            type: 'custom',
            char_filter: ['fa_chars'],
            tokenizer: 'standard',
            filter: [
              'lowercase',
              'decimal_digit',
              'arabic_normalization',
              'persian_normalization',
              'fa_synonyms',
              'persian_stem',
            ],
          },
        },
        normalizer: {
          fa_keyword: {
            type: 'custom',
            char_filter: ['fa_chars'],
            filter: ['lowercase', 'arabic_normalization', 'persian_normalization'],
          },
        },
      },
    },
    mappings: {
      dynamic: 'strict',
      properties: {
        productId: { type: 'keyword' },
        shopId: { type: 'keyword' },
        shopSlug: { type: 'keyword', index: false },
        shopName: {
          type: 'text',
          analyzer: 'fa_index',
          search_analyzer: 'fa_search',
        },
        shopCity: { type: 'keyword', normalizer: 'fa_keyword' },
        market: { type: 'keyword' },
        title: {
          type: 'text',
          analyzer: 'fa_index',
          search_analyzer: 'fa_search',
          fields: {
            stem: { type: 'text', analyzer: 'fa_stem_index', search_analyzer: 'fa_stem_search' },
            // M3.7 (ADR 0035): titles in the regional markets' languages (built-in analyzers:
            // Turkish dotted/dotless i and suffixes; Arabic normalization and light stemming).
            tr: { type: 'text', analyzer: 'turkish' },
            ar: { type: 'text', analyzer: 'arabic' },
          },
        },
        description: {
          type: 'text',
          analyzer: 'fa_stem_index',
          search_analyzer: 'fa_stem_search',
        },
        categoryText: {
          type: 'text',
          analyzer: 'fa_index',
          search_analyzer: 'fa_search',
        },
        attributeText: {
          type: 'text',
          analyzer: 'fa_index',
          search_analyzer: 'fa_search',
        },
        colorText: {
          type: 'text',
          analyzer: 'fa_index',
          search_analyzer: 'fa_search',
        },
        categoryId: { type: 'keyword' },
        categoryPath: { type: 'keyword' },
        gender: { type: 'keyword' },
        ageGroup: { type: 'keyword' },
        attributes: { type: 'keyword' },
        colors: { type: 'keyword', normalizer: 'fa_keyword' },
        sizes: { type: 'keyword', normalizer: 'fa_keyword' },
        minPrice: { type: 'long' },
        maxPrice: { type: 'long' },
        image: { type: 'object', enabled: false },
        // First published image's vector of the worker's current model (M2.2); absent otherwise.
        imageVector: {
          type: 'knn_vector',
          dimension: IMAGE_VECTOR_DIMENSION,
          method: { name: 'hnsw', engine: 'lucene', space_type: 'cosinesimil' },
        },
        imageCount: { type: 'integer' },
        healthScore: { type: 'float' },
        shopScore: { type: 'float' },
        clusterId: { type: 'keyword' },
        collapseKey: { type: 'keyword' },
        createdAt: { type: 'date' },
        updatedAt: { type: 'date' },
        indexedAt: { type: 'date' },
        // ADR 0050: PRODUCT (absent on older writers) or EXTERNAL (a radar item).
        kind: { type: 'keyword' },
        externalUrl: { type: 'keyword', index: false },
        expiresAt: { type: 'date' },
      },
    },
  };
}
