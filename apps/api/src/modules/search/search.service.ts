import { Inject, Injectable } from '@nestjs/common';
import {
  MARKET_INFO,
  translateQuery,
  type ClusterOffer,
  type Gender,
  type PublicCluster,
  type PublicImage,
  type SearchClickBody,
  type SearchHit,
  type SearchHome,
  type SearchQuery,
  type SearchResponse,
  normalizeFa,
  publicImageSchema,
  sortSizes,
  trendColorOf,
} from '@stylist/contracts';
import { Prisma } from '@stylist/db';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { FeaturesService } from '../../infra/features.service';
import { PrismaService } from '../../infra/prisma.service';
import { CategoriesService, SearchDocsService } from '../catalog';
import { OpenSearchClient, OpenSearchError } from './opensearch.client';
import { childRequest } from './child-request';
import { canonicalText } from './canonical';
import {
  type ParsedSearch,
  type SpellingFix,
  longerNames,
  modelCodes,
  parseQuery,
  spellingFixes,
} from './query-parser';
import { DIVERSE_PAGES, STYLIST_SHOP_DECAY, byPlace, diversify } from './diversify';
import { type LookFilter, MARKED, type SearchFilters, buildSearchBody } from './ranking';
import {
  LOOKS,
  type Look,
  NOT_CLOTHES,
  PLUS_SIZES,
  type StyleRequest,
  avoidOf,
  inTurn,
  namedPieces,
  onlyNamed,
  pairOf,
  piecesOf,
  placeOf,
  readStyle,
  withoutHost,
} from './style-looks';

/**
 * [پیکربندی] A garment named with an occasion («مانتو اداری»): with this many products that have
 * both words, the shops' own words are the answer; with fewer, our rules for the occasion help.
 */
const ENOUGH_LITERAL = 8;
/** ADR 0087: every page of an occasion search is cut from one ordered list (20 pages of 24). */
const LOOK_WINDOW = 480;

/** Every filter read from the query off: «does any product have this word at all?». */
const NO_FILTERS = {
  category: null,
  gender: null,
  color: null,
  size: null,
  fit: null,
  fitStrict: false,
  minRial: null,
  maxRial: null,
} satisfies Partial<SearchFilters>;

const sourceSchema = z.object({
  productId: z.string(),
  shopSlug: z.string(),
  shopName: z.string(),
  shopCity: z.string().nullable().optional(),
  title: z.string(),
  categoryId: z.string(),
  colors: z.array(z.string()),
  sizes: z.array(z.string()),
  minPrice: z.number(),
  maxPrice: z.number(),
  image: publicImageSchema.nullable(),
  clusterId: z.string().nullable(),
  // ADR 0050 (absent on platform products).
  kind: z.enum(['PRODUCT', 'EXTERNAL']).optional(),
  externalUrl: z.string().nullable().optional(),
  updatedAt: z.string().optional(),
});
type Source = z.infer<typeof sourceSchema>;

const hitSchema = z.object({
  _score: z.number().nullable().optional(),
  _source: sourceSchema,
  matched_queries: z.array(z.string()).optional(),
  inner_hits: z
    .object({ offers: z.object({ hits: z.object({ total: z.object({ value: z.number() }) }) }) })
    .optional(),
});
const bucket = z.object({ key: z.string(), doc_count: z.number() });
const searchResult = z.object({
  hits: z.object({ hits: z.array(hitSchema) }),
  aggregations: z.object({
    groups: z.object({ value: z.number() }),
    categories: z.object({ buckets: z.array(bucket) }).optional(),
    colors: z.object({ buckets: z.array(bucket) }).optional(),
    sizes: z.object({ buckets: z.array(bucket) }).optional(),
    roots: z.object({ buckets: z.array(bucket) }).optional(),
  }),
});

// [پیکربندی] Newest items on the home page: up to this many per shop, from this many shops.
const HOME_NEWEST = 12;
const HOME_PER_SHOP = 4;
const HOME_SHOPS = 20;

const homeResult = searchResult.extend({
  aggregations: searchResult.shape.aggregations.extend({
    shops: z
      .object({
        buckets: z.array(
          z.object({ newest: z.object({ hits: z.object({ hits: z.array(hitSchema) }) }) }),
        ),
      })
      .optional(),
  }),
});

/** ADR 0050: a radar item links out (counted) and shows when its price was read. */
export function externalFields(
  s: Pick<Source, 'kind' | 'externalUrl' | 'updatedAt'>,
): Pick<SearchHit, 'kind' | 'verified' | 'externalUrl' | 'priceAt'> {
  if (s.kind !== 'EXTERNAL') {
    return { kind: 'PRODUCT', verified: true, externalUrl: null, priceAt: null };
  }
  return {
    kind: 'EXTERNAL',
    verified: false,
    externalUrl: s.externalUrl ?? null,
    priceAt: s.updatedAt ?? null,
  };
}

/**
 * The product's own name of the color asked for, when its photo may show another one: several
 * colors, none named in the title, and no photo said to be in it. The card says so.
 */
export function unseenColor(
  s: Pick<Source, 'title' | 'colors' | 'image'>,
  wanted: readonly string[],
): string | null {
  const plain = (c: string) => ` ${normalizeFa(c).replace(/[-_]/g, ' ')} `;
  const asked = wanted.map(plain);
  if (s.colors.length < 2 || asked.some((c) => plain(s.title).includes(c))) return null;
  return (
    s.colors.find((c) => asked.includes(plain(c))) ??
    s.colors.find((c) => asked.some((w) => plain(c).includes(w))) ??
    null
  );
}

/** Digit runs that could be a phone or card number, and e-mail addresses, never reach the log. */
export function scrubQuery(q: string): string {
  return normalizeFa(q)
    .replace(/[^\s@]+@[^\s@]+/g, '#')
    .replace(/\d[\d\s-]{6,}\d/g, '#')
    .slice(0, 200);
}

/**
 * Public search across shops (M2.1): rule-based query understanding, BM25 with filters and the
 * quality-only ranking, one result per cluster, anonymous search log (no IP, session or user).
 */
@Injectable()
export class SearchService {
  constructor(
    @Inject(OpenSearchClient) private readonly os: OpenSearchClient,
    @Inject(FeaturesService) private readonly features: FeaturesService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SearchDocsService) private readonly docs: SearchDocsService,
  ) {}

  private get db() {
    return this.prisma.unscoped('public search: clusters and the anonymous search log (M2.1)');
  }

  private async assertOn(): Promise<void> {
    if (!(await this.features.get()).publicSearch) throw new DomainError('SEARCH_DISABLED');
    // Isolated tests can omit the engine. A configured engine outage is SEARCH_UNAVAILABLE.
    if (!this.os.enabled) throw new DomainError('SEARCH_DISABLED');
  }

  private async run(body: Record<string, unknown>): Promise<z.infer<typeof searchResult>> {
    try {
      const res = await this.os.request('POST', `/${this.os.alias}/_search`, searchResult, body);
      if (!res) throw new DomainError('SEARCH_UNAVAILABLE');
      return res;
    } catch (err) {
      if (err instanceof OpenSearchError) throw new DomainError('SEARCH_UNAVAILABLE');
      throw err;
    }
  }

  /** The platform products' own photos in the color asked for; a failure leaves the main photo. */
  private photos(
    hits: readonly z.infer<typeof hitSchema>[],
    colors: readonly string[],
  ): Promise<Map<string, PublicImage>> {
    const ids = hits.filter((h) => h._source.kind !== 'EXTERNAL').map((h) => h._source.productId);
    return this.docs.photosInColor(ids, colors).catch(() => new Map<string, PublicImage>());
  }

  private hit(
    h: z.infer<typeof hitSchema>,
    photos: ReadonlyMap<string, PublicImage> = new Map(),
    wanted: readonly string[] = [],
  ): SearchHit {
    const s = h._source;
    return {
      productId: s.productId,
      clusterId: s.clusterId,
      offerCount: Math.max(1, h.inner_hits?.offers.hits.total.value ?? 1),
      title: s.title,
      shopSlug: s.shopSlug,
      shopName: s.shopName,
      minPriceRial: String(s.minPrice),
      priceVaries: s.minPrice !== s.maxPrice,
      image: photos.get(s.productId) ?? s.image,
      colors: s.colors,
      alsoInColor: photos.has(s.productId) ? null : unseenColor(s, wanted),
      ...externalFields(s),
    };
  }

  /** `shopIds` (M3.5): a platform-API key that embeds its own catalog only. */
  async search(q: SearchQuery, scope: { shopIds?: string[] } = {}): Promise<SearchResponse> {
    await this.assertOn();
    const started = Date.now();
    const all = await this.categories.all();
    // M3.7: a query in another market's language: the understood words (as Persian) give the
    // filters; the other words stay as typed for the text match. Prices are read in Persian only.
    const lang = q.lang ?? MARKET_INFO[q.market].locale;
    // «با شلوار کرم چی بپوشم»: what goes with it, not that garment again.
    const pair = lang === 'fa' ? this.pair(q.q, all) : null;
    const asked = pair?.rest ?? withoutHost(q.q);
    let parsed = ((): ParsedSearch => {
      if (lang === 'fa') return parseQuery(asked, { categories: all });
      const t = translateQuery(q.q, lang);
      // Dari is close enough to Persian for the Persian parser to read all of it.
      if (lang === 'fa-AF') {
        const p = parseQuery(`${t.understood} ${t.rest}`, { categories: all });
        return { ...p, minRial: null, maxRial: null };
      }
      const p = parseQuery(t.understood, { categories: all });
      return {
        ...p,
        text: [p.text, t.rest].filter((w) => w.length > 0).join(' '),
        minRial: null,
        maxRial: null,
      };
    })();
    // A category chosen on the page that is not the text's own («بلوز مردانه», then «تیشرت»): the
    // shopper's word still holds, so the number on the filter is the number of results.
    const garment = (p: ParsedSearch): Pick<SearchFilters, 'titleWord' | 'titleWordOnly'> => {
      if (p.category === null || p.categoryWord === null) return {};
      const titleWord = {
        word: p.categoryWord,
        not: longerNames(p.categoryWord, p.category, { categories: all }),
      };
      if (q.category === undefined) return { titleWord };
      const related =
        `${p.category}.`.startsWith(`${q.category}.`) ||
        `${q.category}.`.startsWith(`${p.category}.`);
      return related ? {} : { titleWord, titleWordOnly: true };
    };
    const filtersOf = (p: ParsedSearch): SearchFilters => ({
      text: p.text,
      category: q.category ?? p.category,
      gender: q.gender ?? p.gender,
      color: q.color ?? p.color,
      size: q.size ?? p.size,
      fit: q.fit ?? p.fit,
      fitStrict: q.fit !== undefined,
      minRial: q.min !== undefined ? BigInt(q.min) : p.minRial,
      maxRial: q.max !== undefined ? BigInt(q.max) : p.maxRial,
      ...(scope.shopIds ? { shopIds: scope.shopIds } : {}),
      market: q.market,
      // ADR 0050: other shops' radar items too, but never for a platform-API key's own catalog.
      external: !scope.shopIds,
    });
    let filters = filtersOf(parsed);
    let word = garment(parsed);
    // «ارزون‌ترین تیشرت»: the order named in the text, unless the shopper chose one on the page.
    const sort = q.sort ?? parsed.sort ?? 'relevance';
    // ADR 0057: the first pages of a relevance search come from one wider window, ordered so that
    // no shop fills them (diversify); later pages and the explicit sorts keep the plain order.
    const from = (q.page - 1) * q.limit;
    const window = sort === 'relevance' ? q.limit * DIVERSE_PAGES : 0;
    const inWindow = from + q.limit <= window;
    const query = (relaxed: boolean, change: Partial<SearchFilters> = {}) => {
      const body = buildSearchBody(
        { ...filters, ...word, ...change },
        {
          sort,
          from: inWindow ? 0 : from,
          size: inWindow ? window : q.limit,
          now: new Date(),
          facets: true,
          relaxed,
        },
      );
      (body.collapse as Record<string, unknown>).inner_hits = { name: 'offers', size: 0 };
      return this.run(body);
    };
    // ADR 0087: an occasion or a style («یه استایل واسه مراسم خاکسپاری آقا»). Never for a child.
    const child = childRequest(q.q) || filters.text.split(' ').includes('بچه');
    const style = child || lang !== 'fa' ? null : readStyle(asked, parsed.text);
    if (style && parsed.gender === null && (style.look || style.style || style.clothes)) {
      parsed = { ...parsed, gender: style.gender };
      filters = filtersOf(parsed);
    }
    // «استایل با شلوار جین»: jeans; «استایل» itself is on no title.
    if (style?.style && style.look === null) {
      parsed = { ...parsed, text: style.rest };
      filters = filtersOf(parsed);
    }
    if (style?.plus && parsed.size === null) {
      parsed = { ...parsed, text: style.rest };
      filters = { ...filtersOf(parsed), largeSizes: PLUS_SIZES, notStarts: NOT_CLOTHES };
    }
    if (style?.look && filters.gender === null && style.gender !== null) {
      filters = { ...filters, gender: style.gender };
    }
    const styled = style ? await this.styled(q, style, parsed, filters, word, pair) : null;
    if (styled) {
      return this.answer(q, all, styled.res, {
        parsed: { ...parsed, text: style?.rest ?? '' },
        items: styled.items,
        closest: styled.closest,
        corrected: style?.corrected ? [style.corrected] : [],
        look: styled.look,
        filters: { ...filters, text: style?.rest ?? '' },
        started,
      });
    }
    let res = await query(false);
    const none = () => res.aggregations.groups.value === 0;
    // A garment, color or gender word with a slip («تیشرط»): read as the word it is close to, but
    // only when no product has it as typed (a fabric or a brand is never «corrected»).
    const corrected: SpellingFix[] = [];
    if (none() && lang === 'fa' && filters.text !== '') {
      for (const fix of spellingFixes(filters.text, { categories: all })) {
        const known = await query(false, { ...NO_FILTERS, text: fix.from });
        if (known.aggregations.groups.value === 0) corrected.push(fix);
      }
      if (corrected.length > 0) {
        const to = new Map(corrected.map((c) => [c.from, c.to]));
        const text = canonicalText(q.q)
          .split(' ')
          .map((w) => to.get(w) ?? w)
          .join(' ');
        parsed = parseQuery(text, { categories: all });
        filters = filtersOf(parsed);
        word = garment(parsed);
        res = await query(false);
      }
    }
    // A long query with one word no product uses («… برای تابستان») should not end empty: try
    // again letting any one word match; the filters the shopper asked for still hold.
    let closest = false;
    if (none() && !child && filters.text.split(' ').length >= 2) {
      res = await query(true);
      closest = !none();
    }
    // A model code names one product: it wins over the garment word («شومیز D397» may be filed under
    // shirts, not blouses).
    const codes = modelCodes(filters.text);
    if (none() && codes !== '') {
      res = await query(false, { text: codes, category: q.category ?? null });
    }
    // «لباس مردانه»: clothes in general, so every product that passes the filters is an answer.
    if (none() && style?.clothes && filters.category === null) {
      res = await query(false, { text: style.rest, notStarts: NOT_CLOTHES });
    }
    // Still nothing: words no product has («راحتی», «برای دانشگاه») must not hide what was
    // understood. The filters alone, marked `closest`, and only when the text named a garment or a
    // color: «مردانه» or a price alone would list the whole shop for a bag. Never for a
    // child's clothes: «بچگانه» is not a word to drop, adults' garments are no answer.
    const loose: Partial<SearchFilters>[] = [];
    if (
      !child &&
      (filters.text !== '' || word.titleWordOnly) &&
      (parsed.category ?? parsed.color) !== null
    ) {
      if (filters.text !== '') loose.push({ text: '' });
      if (word.titleWordOnly) loose.push({ text: '', titleWord: null });
    }
    for (const change of loose) {
      if (!none()) break;
      res = await query(false, change);
      closest = !none();
    }
    const hits = inWindow
      ? diversify(
          res.hits.hits,
          (h) => h._source.shopSlug,
          (h, i) => h._score ?? byPlace(res.hits.hits.length)(h, i),
        ).slice(from, from + q.limit)
      : res.hits.hits;
    const wanted = filters.color === null ? [] : [filters.color];
    const photos = await this.photos(hits, wanted);
    return this.answer(q, all, res, {
      parsed,
      items: hits.map((h) => this.hit(h, photos, wanted)),
      closest,
      corrected,
      look: null,
      filters,
      started,
    });
  }

  /** The garment they already have, where it is worn, and the request without it. */
  private pair(
    raw: string,
    categories: Awaited<ReturnType<CategoriesService['all']>>,
  ): { garment: string; place: string; rest: string } | null {
    const found = pairOf(raw);
    if (!found) return null;
    const own = parseQuery(found.garment, { categories });
    const place = placeOf(found.garment, own.category);
    if (place === null) return null;
    const hers = /^(?:outer\.manteau|bottom\.skirt|one\.)/.test(own.category ?? '');
    const who = own.gender === 'MALE' ? ' مردانه' : own.gender === 'FEMALE' || hers ? ' زنانه' : '';
    return { garment: found.garment, place, rest: `${found.rest}${who}` };
  }

  /** The response of a search, with its log row (first page only). */
  private async answer(
    q: SearchQuery,
    all: Awaited<ReturnType<CategoriesService['all']>>,
    res: z.infer<typeof searchResult>,
    a: Pick<SearchResponse, 'items' | 'closest' | 'corrected' | 'look'> & {
      parsed: ParsedSearch;
      filters: SearchFilters;
      started: number;
    },
  ): Promise<SearchResponse> {
    const { parsed } = a;
    const total = res.aggregations.groups.value;
    const names = new Map(all.map((c) => [c.id, c.nameFa]));
    const logId =
      q.page === 1
        ? await this.log(
            q.q,
            {
              ...a.filters,
              ...(a.closest ? { closest: true } : {}),
              ...(a.look ? { look: a.look.id } : {}),
            },
            total,
            Date.now() - a.started,
          ).catch(() => null)
        : null;
    return {
      currency: MARKET_INFO[q.market].currency,
      items: a.items,
      total,
      page: q.page,
      pageCount: Math.min(20, Math.ceil(total / q.limit)),
      parsed: {
        text: parsed.text,
        category: parsed.category,
        gender: parsed.gender,
        color: parsed.color,
        size: parsed.size,
        fit: parsed.fit,
        minRial: parsed.minRial?.toString() ?? null,
        maxRial: parsed.maxRial?.toString() ?? null,
        sort: parsed.sort,
      },
      facets: {
        // Radar items without a category have no chip of their own.
        categories: (res.aggregations.categories?.buckets ?? [])
          .filter((b) => b.key !== '')
          .map((b) => ({ value: b.key, nameFa: names.get(b.key) ?? b.key, count: b.doc_count })),
        // The index keeps Arabic letters («مشكي»); a shopper reads and filters by Persian ones.
        colors: (res.aggregations.colors?.buckets ?? []).map((b) => ({
          value: normalizeFa(b.key),
          count: b.doc_count,
        })),
        sizes: sortSizes((res.aggregations.sizes?.buckets ?? []).map((b) => b.key)).map((k) => ({
          value: k.toUpperCase(),
          count: res.aggregations.sizes?.buckets.find((b) => b.key === k)?.doc_count ?? 0,
        })),
      },
      closest: a.closest,
      corrected: a.corrected,
      look: a.look,
      logId,
    };
  }

  /**
   * ADR 0087: the answer to an occasion or a style, or null when the plain search answers better.
   * The garments, colors and unwanted words come from `LOOKS`; every filter the shopper asked for
   * (gender, size, price, color) still holds.
   */
  private async styled(
    q: SearchQuery,
    style: StyleRequest,
    parsed: ParsedSearch,
    filters: SearchFilters,
    word: Pick<SearchFilters, 'titleWord' | 'titleWordOnly'>,
    pair: { garment: string; place: string } | null,
  ): Promise<{
    res: z.infer<typeof searchResult>;
    items: SearchHit[];
    closest: boolean;
    look: SearchResponse['look'];
  } | null> {
    // «استایل مردانه» with no occasion is an everyday one; «لباس مردانه» is every garment.
    const named = parsed.category !== null;
    const id = style.look ?? (pair ? 'PAIR' : style.style && !named ? 'EVERYDAY' : null);
    if (id === null) return null;
    const look: Look = LOOKS[id];
    // A dress says who it is for.
    const dress = parsed.category?.startsWith('one') === true;
    const gender = filters.gender ?? (dress ? 'FEMALE' : null);
    const pieces = piecesOf(id, gender === 'UNISEX' ? null : gender, pair?.place ?? null);
    if (!named && pieces.length === 0) return null;
    const sort = q.sort ?? parsed.sort ?? 'relevance';
    const now = new Date();

    const base: LookFilter = {
      pieces: named ? null : pieces,
      avoid: avoidOf(style, q.q),
      plain: look.plain === true,
      // Their own color instead of ours; the same one stays exact («مشکی», not «مشکی-زرد»).
      colors:
        filters.color === null
          ? (look.colors ?? [])
          : look.colors?.includes(filters.color)
            ? [filters.color]
            : [],
      marks: look.marks ?? [],
      attribute: look.attribute ?? null,
      marksCount: look.modifier !== true,
    };
    const page = { sort, from: 0, now, facets: true };
    const run = (change: Partial<SearchFilters>) =>
      this.run(
        buildSearchBody(
          { ...filters, ...word, notStarts: NOT_CLOTHES, ...change },
          { ...page, size: LOOK_WINDOW },
        ),
      );
    const count = (r: z.infer<typeof searchResult>) => r.aggregations.groups.value;

    // The shops' own words first, when the shopper named a product («مانتو اداری», «ست اسپرت»).
    // A color rule («ختم») always holds, so it never takes this way.
    // «کت اداری»: a garment of the look with no category of its own («کت» also stems to «کتان»).
    const jacket = named || style.rest === 'ست' ? [] : onlyNamed(pieces, style.rest);
    const product =
      jacket.length === 0 && (named || (!style.style && !style.clothes && style.rest !== ''));
    let literal = 0;
    if (product && base.colors.length === 0) {
      literal = count(
        await this.run(
          buildSearchBody({ ...filters, ...word }, { ...page, size: 0, facets: false }),
        ),
      );
      if (literal >= ENOUGH_LITERAL) return null;
    }

    const text = style.rest;
    const approximate = look.approximate === true;
    const tries: { change: Partial<SearchFilters> & { look: LookFilter }; closest: boolean }[] = [];
    // A category holds more than what fits («شلوار اداری» is no jogger): its fitting garments first.
    const fitting = named ? namedPieces(pieces, parsed.categoryWord, parsed.category) : [];
    if (fitting.length > 0) {
      tries.push({ change: { text, look: { ...base, pieces: fitting } }, closest: approximate });
    }
    if (jacket.length > 0) {
      tries.push({
        change: { text: '', look: { ...base, pieces: jacket, marksCount: false } },
        closest: approximate,
      });
    }
    tries.push({ change: { text, look: base }, closest: approximate });
    // «جوراب ورزشی»: other shops do sell what was named, so the plain search shows it. A word no
    // product has at all («مرتب»، «بوهو») is left out instead, and the page says so.
    const loose =
      text === '' ||
      text === 'ست' ||
      named ||
      !product ||
      count(
        await this.run(
          buildSearchBody({ ...filters, ...NO_FILTERS, text }, { ...page, size: 0, facets: false }),
        ),
      ) === 0;
    if (loose && text !== '') {
      if (fitting.length > 0) {
        tries.push({ change: { text: '', look: { ...base, pieces: fitting } }, closest: true });
      }
      tries.push({ change: { text: '', look: base }, closest: true });
    }
    if (loose && base.colors.length > 0 && look.colorsNext) {
      const colors = look.colorsNext;
      tries.push({ change: { text: '', look: { ...base, colors } }, closest: true });
    }
    // Dresses filed under no category at all («پیراهن زنانه برای عروسی»).
    if (dress) {
      tries.push({
        change: {
          text: '',
          category: q.category ?? null,
          titleWord: null,
          look: { ...base, pieces },
        },
        closest: true,
      });
    }
    let found: {
      res: z.infer<typeof searchResult>;
      closest: boolean;
      look: LookFilter;
    } | null = null;
    for (const t of tries) {
      const res = await run(t.change);
      if (count(res) > 0 && count(res) >= literal) {
        found = { res, closest: t.closest, look: t.change.look };
        break;
      }
    }
    if (!found) return null;

    const hits = found.res.hits.hits;
    const colors = filters.color ? [filters.color] : found.look.colors;
    const wanted = colors.map((c) => normalizeFa(c));
    const photos = await this.photos(hits, colors);
    const used = found.look.pieces ?? [];
    const pieceOf = (h: (typeof hits)[number]) =>
      used.find((p) => h.matched_queries?.includes(p.id))?.id ?? h._source.categoryId;
    /** Its photo surely shows the color: the title says it, or there is no other color. */
    const sure = (h: (typeof hits)[number]) =>
      wanted.length === 0 ||
      (h._source.colors.some((c) => wanted.includes(normalizeFa(c))) &&
        (h._source.colors.length === 1 ||
          photos.has(h._source.productId) ||
          wanted.some((c) => normalizeFa(h._source.title).includes(c))));
    /** Its photo surely shows another one (the shop named the photo's color). */
    const other = (h: (typeof hits)[number]) => (h._source.image?.colorName ?? null) !== null;
    const tierOf = (h: (typeof hits)[number]) => {
      if (!sure(h)) return other(h) ? 3 : 2;
      return base.marksCount && h.matched_queries?.includes(MARKED) ? 0 : 1;
    };
    const ordered =
      sort === 'relevance'
        ? inTurn(
            diversify(
              hits,
              (h) => `${pieceOf(h)}|${h._source.shopSlug}`,
              (h, i) => h._score ?? byPlace(hits.length)(h, i),
              STYLIST_SHOP_DECAY,
            ),
            pieceOf,
            used.map((p) => p.id),
            tierOf,
            // «لباس مجلسی»: what shops call so, dresses first; «استایل» is a whole outfit.
            style.clothes && !style.style ? [0] : [],
          )
        : hits;
    const from = (q.page - 1) * q.limit;
    return {
      res: found.res,
      items: (await this.withOffers(ordered.slice(from, from + q.limit))).map((h) =>
        this.hit(h, photos, wanted),
      ),
      closest: found.closest,
      look: pair
        ? { id: 'PAIR', word: pair.garment }
        : style.look && style.word
          ? { id: style.look, word: style.word }
          : null,
    };
  }

  /** The number of shops of each clustered product on the page (one more query only if any). */
  private async withOffers<T extends z.infer<typeof hitSchema>>(hits: T[]): Promise<T[]> {
    const clusters = hits.map((h) => h._source.clusterId).filter((c) => c !== null);
    if (clusters.length === 0) return hits;
    const res = await this.os.request(
      'POST',
      `/${this.os.alias}/_search`,
      z.object({
        aggregations: z.object({ clusters: z.object({ buckets: z.array(bucket) }) }),
      }),
      {
        size: 0,
        query: { terms: { clusterId: clusters } },
        aggs: { clusters: { terms: { field: 'clusterId', size: clusters.length } } },
      },
    );
    const counts = new Map(res?.aggregations.clusters.buckets.map((b) => [b.key, b.doc_count]));
    return hits.map((h) => ({
      ...h,
      inner_hits: {
        offers: { hits: { total: { value: counts.get(h._source.clusterId ?? '') ?? 1 } } },
      },
    }));
  }

  /**
   * M3.1 (ADR 0029): candidates of one stylist slot — public products in any of `categories`, of
   * the gender (or unisex), in the size if given, up to the budget — in organic ranking order
   * (relevance × freshness × shop score × data health; no paid field). Not logged.
   */
  async stylistCandidates(input: {
    productId?: string;
    categories: readonly string[];
    gender: Gender;
    size: string | null;
    maxRial: bigint;
    limit: number;
    /** M3.5: only these shops (a platform-API key). */
    shopIds?: string[];
    /** ADR 0058: radar brands too (never for a platform-API key's own catalog). */
    external?: boolean;
    /** The shopper's word for the piece («جاگر»): only pieces that match it. */
    text?: string;
  }): Promise<SearchHit[]> {
    await this.assertOn();
    const body = buildSearchBody(
      {
        // No text unless the shopper named the piece's style; color preference is scored later.
        text: input.text ? normalizeFa(input.text) : '',
        category: null,
        categories: [...input.categories],
        ...(input.productId ? { productId: input.productId } : {}),
        adultOnly: true,
        ...(input.shopIds ? { shopIds: input.shopIds } : {}),
        external: input.external === true && !input.shopIds,
        gender: input.gender,
        color: null,
        size: input.size,
        fit: null,
        fitStrict: false,
        minRial: null,
        maxRial: input.maxRial,
      },
      {
        sort: 'relevance',
        from: 0,
        // A wider window, then shops taken in turn (owner, 1405/09/24: the stylist builds the
        // outfit from all shops, not from the one with the most products).
        size: input.limit * 2,
        now: new Date(),
        facets: false,
        relaxed: true,
      },
    );
    const res = await this.run(body);
    const all = res.hits.hits;
    return diversify(
      all,
      (h) => h._source.shopSlug,
      (h, i) => h._score ?? byPlace(all.length)(h, i),
      STYLIST_SHOP_DECAY,
    )
      .slice(0, input.limit)
      .map((h) => this.hit(h));
  }

  /** Search log row (M2.1 task 9): normalized, scrubbed query and filters; nothing personal. */
  private async log(
    raw: string,
    filters: Record<string, unknown>,
    resultCount: number,
    tookMs: number,
  ): Promise<string> {
    const json = JSON.parse(
      JSON.stringify(filters, (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)),
    ) as Prisma.InputJsonObject;
    const row = await this.db.searchLog.create({
      data: {
        query: scrubQuery(raw),
        filters: {
          ...json,
          text: scrubQuery(typeof filters.text === 'string' ? filters.text : ''),
        },
        resultCount,
        tookMs,
      },
      select: { id: true },
    });
    return row.id.toString();
  }

  /**
   * M2.8 insights: the most frequent public searches with no result in [from, to) that concern a
   * shop's market: a category filter among `categoryIds`, or query text holding one of `terms`.
   * A search answered with the `closest` products only is still an unmet demand.
   * Only queries made at least `minCount` times (never one person's single search).
   */
  async zeroResultsFor(
    scope: { categoryIds: string[]; terms: string[] },
    from: Date,
    to: Date,
    minCount: number,
    limit = 10,
  ): Promise<{ query: string; count: number }[]> {
    if (scope.categoryIds.length === 0 && scope.terms.length === 0) return [];
    const patterns = scope.terms.map((t) => `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    const rows = await this.db.$queryRaw<{ query: string; n: bigint }[]>`
      SELECT query, count(*) AS n
      FROM search_logs
      WHERE ("resultCount" = 0 OR filters->>'closest' = 'true') AND at >= ${from} AND at < ${to} AND query <> ''
        AND (filters->>'category' = ANY(${scope.categoryIds}::text[])
             OR query ILIKE ANY(${patterns}::text[]))
      GROUP BY query
      HAVING count(*) >= ${minCount}
      ORDER BY n DESC, query ASC
      LIMIT ${limit}`;
    return rows.map((r) => ({ query: r.query, count: Number(r.n) }));
  }

  /**
   * M3.6 (ADR 0034): public searches per category and per color in [from, to). Counts only,
   * from the parsed filters (never the query text); a color counts only as a canonical trend color.
   * Distinct query texts are counted, so one person repeating a search does not make a trend.
   */
  async trendSignals(
    from: Date,
    to: Date,
  ): Promise<{ dimension: 'CATEGORY' | 'COLOR'; key: string; n: number }[]> {
    const rows = await this.db.$queryRaw<{ dim: string; key: string; n: bigint }[]>`
      SELECT 'CATEGORY' AS dim, filters->>'category' AS key, count(DISTINCT query) AS n
      FROM search_logs
      WHERE at >= ${from} AND at < ${to} AND filters->>'category' IS NOT NULL
        AND coalesce(filters->>'market', 'IR') = 'IR'
      GROUP BY 2
      UNION ALL
      SELECT 'COLOR' AS dim, filters->>'color' AS key, count(DISTINCT query) AS n
      FROM search_logs
      WHERE at >= ${from} AND at < ${to} AND filters->>'color' IS NOT NULL
        AND coalesce(filters->>'market', 'IR') = 'IR'
      GROUP BY 2`;
    const out = new Map<string, { dimension: 'CATEGORY' | 'COLOR'; key: string; n: number }>();
    for (const r of rows) {
      const dimension = r.dim === 'COLOR' ? 'COLOR' : 'CATEGORY';
      const key = dimension === 'COLOR' ? trendColorOf(r.key) : r.key;
      if (!key) continue;
      const k = `${dimension}|${key}`;
      out.set(k, { dimension, key, n: (out.get(k)?.n ?? 0) + Number(r.n) });
    }
    return [...out.values()];
  }

  /**
   * M2.9 (ADR 0028): whether a search log id names a public search with results made within the
   * last `windowHours` (an order click from it counts as from search).
   */
  async validReferral(id: bigint, windowHours: number): Promise<boolean> {
    const n = await this.db.searchLog.count({
      where: {
        id,
        resultCount: { gt: 0 },
        at: { gte: new Date(Date.now() - windowHours * 3_600_000) },
      },
    });
    return n > 0;
  }

  /**
   * ADR 0053: public searches (Iran market) in [from, to) whose category filter is one of
   * `categoryIds`: per category, and the texts made at least `minCount` times. Counts only.
   */
  async demandFor(
    categoryIds: readonly string[],
    from: Date,
    to: Date,
    minCount: number,
    limit = 15,
  ): Promise<{
    categories: { categoryId: string; searches: number }[];
    queries: { query: string; count: number }[];
  }> {
    if (categoryIds.length === 0) return { categories: [], queries: [] };
    const ids = [...categoryIds];
    const [cats, texts] = await Promise.all([
      this.db.$queryRaw<{ c: string; n: bigint }[]>`
        SELECT filters->>'category' AS c, count(*) AS n
        FROM search_logs
        WHERE at >= ${from} AND at < ${to} AND filters->>'category' = ANY(${ids}::text[])
          AND coalesce(filters->>'market', 'IR') = 'IR'
        GROUP BY 1
        ORDER BY n DESC, c ASC`,
      this.db.$queryRaw<{ query: string; n: bigint }[]>`
        SELECT query, count(*) AS n
        FROM search_logs
        WHERE at >= ${from} AND at < ${to} AND filters->>'category' = ANY(${ids}::text[])
          AND coalesce(filters->>'market', 'IR') = 'IR' AND query <> ''
        GROUP BY query
        HAVING count(*) >= ${minCount}
        ORDER BY n DESC, query ASC
        LIMIT ${limit}`,
    ]);
    return {
      categories: cats.map((r) => ({ categoryId: r.c, searches: Number(r.n) })),
      queries: texts.map((r) => ({ query: r.query, count: Number(r.n) })),
    };
  }

  /**
   * ADR 0052: the scrubbed text of a public search logged within `withinMs` that had results, or
   * null. Only the text leaves this module (no filters, time or click).
   */
  async recentQuery(logId: string, withinMs: number): Promise<string | null> {
    const row = await this.db.searchLog.findFirst({
      where: {
        id: BigInt(logId),
        resultCount: { gt: 0 },
        at: { gte: new Date(Date.now() - withinMs) },
      },
      select: { query: true },
    });
    return row ? row.query : null;
  }

  /** The first click of a logged search (position is 1-based). */
  async click(body: SearchClickBody): Promise<void> {
    await this.db.searchLog.updateMany({
      where: {
        id: BigInt(body.logId),
        clickedAt: null,
        resultCount: { gte: body.position },
        at: { gte: new Date(Date.now() - 86_400_000) },
      },
      data: {
        clickedProduct: body.productId,
        clickedPosition: body.position,
        clickedAt: new Date(),
      },
    });
  }

  /**
   * M4.5: clicks on these products in search results per product and day in [from, to). The
   * caller passes its own shop's product ids; counts only (no query text leaves this module).
   */
  async productClicks(
    productIds: readonly string[],
    from: Date,
    to: Date,
  ): Promise<{ productId: string; at: Date; count: number }[]> {
    if (productIds.length === 0) return [];
    const rows = await this.db.$queryRaw<{ product: string; day: Date; n: bigint }[]>`
      SELECT "clickedProduct" AS product, date_trunc('day', "clickedAt") AS day, count(*) AS n
      FROM search_logs
      WHERE "clickedProduct" = ANY(${[...productIds]}::text[])
        AND "clickedAt" >= ${from} AND "clickedAt" < ${to}
      GROUP BY 1, 2`;
    return rows.map((r) => ({ productId: r.product, at: r.day, count: Number(r.n) }));
  }

  /**
   * Home page: main categories with counts and the newest items. ADR 0057: radar items of other
   * brands too, and the newest of every shop in turn (no shop fills the row).
   */
  async home(): Promise<SearchHome> {
    await this.assertOn();
    const all = await this.categories.all();
    const roots = all.filter((c) => c.parentId === null);
    const body = buildSearchBody(
      {
        text: '',
        category: null,
        gender: null,
        color: null,
        size: null,
        fit: null,
        fitStrict: false,
        minRial: null,
        maxRial: null,
        external: true,
      },
      { sort: 'newest', from: 0, size: 0, now: new Date(), facets: false },
    );
    const aggs = body.aggs as Record<string, unknown>;
    aggs.roots = {
      terms: { field: 'categoryPath', include: roots.map((r) => r.id), size: roots.length },
    };
    // ADR 0057: the newest few of every shop, shops with the newest first. A radar shop's items
    // are all «new» after each refresh, so one shop would otherwise fill the row.
    aggs.shops = {
      terms: { field: 'shopId', size: HOME_SHOPS, order: { latest: 'desc' } },
      aggs: {
        latest: { max: { field: 'updatedAt' } },
        newest: {
          top_hits: {
            size: HOME_PER_SHOP,
            sort: [{ updatedAt: 'desc' }, { productId: 'asc' }],
            _source: { excludes: ['description', 'attributeText', 'imageVector'] },
          },
        },
      },
    };
    let res: z.infer<typeof homeResult>;
    try {
      const out = await this.os.request('POST', `/${this.os.alias}/_search`, homeResult, body);
      if (!out) throw new DomainError('SEARCH_UNAVAILABLE');
      res = out;
    } catch (err) {
      if (err instanceof OpenSearchError) throw new DomainError('SEARCH_UNAVAILABLE');
      throw err;
    }
    const perShop = (res.aggregations.shops?.buckets ?? []).map((b) => b.newest.hits.hits);
    // In turn: the newest of each shop, then the second of each, and so on.
    const newest: z.infer<typeof hitSchema>[] = [];
    for (let i = 0; i < HOME_PER_SHOP && newest.length < HOME_NEWEST; i++) {
      for (const list of perShop) {
        const h = list[i];
        if (h && newest.length < HOME_NEWEST) newest.push(h);
      }
    }
    const counts = new Map(
      (res.aggregations.roots?.buckets ?? []).map((b) => [b.key, b.doc_count] as const),
    );
    return {
      categories: roots
        .map((r) => ({ id: r.id, nameFa: r.nameFa, count: counts.get(r.id) ?? 0 }))
        .filter((c) => c.count > 0),
      newest: newest.map((h) => this.hit(h)),
    };
  }

  /** One product offered by several shops (`/p/[clusterId]`): only public offers, cheapest first. */
  async cluster(id: string): Promise<PublicCluster> {
    await this.assertOn();
    const cluster = await this.db.productCluster.findUnique({
      where: { id },
      select: { id: true, title: true, categoryId: true, members: { select: { productId: true } } },
    });
    if (!cluster) throw new DomainError('CLUSTER_NOT_FOUND');
    const ids = cluster.members.map((m) => m.productId);
    const res = await this.os
      .request(
        'POST',
        `/${this.os.alias}/_search`,
        z.object({ hits: z.object({ hits: z.array(z.object({ _source: sourceSchema })) }) }),
        {
          size: 100,
          _source: { excludes: ['description', 'attributeText', 'imageVector'] },
          query: { bool: { filter: [{ terms: { productId: ids } }] } },
          sort: [{ minPrice: 'asc' }, { productId: 'asc' }],
        },
      )
      .catch((err: unknown) => {
        if (err instanceof OpenSearchError) throw new DomainError('SEARCH_UNAVAILABLE');
        throw err;
      });
    const offers: ClusterOffer[] = (res?.hits.hits ?? []).map(
      ({ _source: s }: { _source: Source }) => ({
        productId: s.productId,
        shopSlug: s.shopSlug,
        shopName: s.shopName,
        shopCity: s.shopCity ?? null,
        minPriceRial: String(s.minPrice),
        priceVaries: s.minPrice !== s.maxPrice,
        image: s.image,
        colors: s.colors,
        sizes: s.sizes.map((x) => x.toUpperCase()),
      }),
    );
    if (offers.length === 0) throw new DomainError('CLUSTER_NOT_FOUND');
    const category = await this.categories.find(cluster.categoryId);
    return {
      id: cluster.id,
      title: cluster.title,
      categoryId: cluster.categoryId,
      categoryName: category?.nameFa ?? cluster.categoryId,
      offers,
    };
  }
}
