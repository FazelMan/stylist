import type { SearchResponse } from '@stylist/contracts';
import { fa, type MessageKey, t } from '@stylist/i18n';
import { formatToman, toFaDigits } from '@stylist/ui';
import Link from 'next/link';
import { searchHref } from '../../lib/discovery';
import { HitCard } from './HitCard';
import { RadarSeen } from './RadarSeen';

const label = (key: string, params?: Record<string, string>) =>
  t(`discovery.${key}` as MessageKey, params);
/** Same Persian names as the attribute editor (fa.json `attributes.values.fit`). */
const fitLabel = (fit: string) => t(`attributes.values.fit.${fit}` as MessageKey);

function Chip({
  href,
  active,
  children,
}: {
  href: string;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'true' : undefined}
      className={`inline-flex min-h-11 shrink-0 items-center rounded-full border px-3 py-1 text-sm ${
        active
          ? 'border-brand-600 bg-brand-50 text-brand-700'
          : 'border-gray-200 bg-white text-gray-700'
      }`}
    >
      {children}
    </Link>
  );
}

/** Results of a search or a category page: what was understood, filters, sort, grid, pages. */
export function Results({
  res,
  base,
  query,
  fixedCategory,
}: {
  res: SearchResponse;
  base: string;
  query: Record<string, string>;
  fixedCategory?: string;
}) {
  const p = res.parsed;
  const categoryName = p.category
    ? (res.facets.categories.find((c) => c.value === p.category)?.nameFa ??
      (fa.editorial.categories as Record<string, string>)[p.category.replaceAll('.', '_')])
    : null;
  const understood = [
    categoryName
      ? label('chipCategory', {
          value: categoryName,
        })
      : null,
    p.gender ? label(`gender${p.gender}`) : null,
    p.color ? label('chipColor', { value: p.color }) : null,
    p.size ? label('chipSize', { value: toFaDigits(p.size) }) : null,
    p.fit ? label('chipFit', { value: fitLabel(p.fit) }) : null,
    p.minRial ? label('chipMin', { value: formatToman(BigInt(p.minRial)) }) : null,
    p.maxRial ? label('chipMax', { value: formatToman(BigInt(p.maxRial)) }) : null,
  ].filter((x): x is string => x !== null);
  const filtered = Boolean(
    query.category ?? query.color ?? query.size ?? query.gender ?? query.fit,
  );
  // The order in effect: chosen here, else named in the text («ارزون‌ترین تیشرت»).
  const sort = query.sort ?? p.sort ?? 'relevance';
  const page = res.page;
  const pageHref = (n: number) => {
    const href = searchHref(base, query, {});
    return n === 1 ? href : `${href}${href.includes('?') ? '&' : '?'}page=${String(n)}`;
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-4">
        <p className="text-sm text-gray-600" data-testid="search-count">
          {label('resultCount', { count: toFaDigits(res.total) })}
        </p>
        <nav aria-label={label('sort')} className="flex gap-2 overflow-x-auto">
          {(['relevance', 'price_asc', 'price_desc', 'newest'] as const).map((s) => (
            <Chip
              key={s}
              href={searchHref(base, query, {
                sort: s === (p.sort ?? 'relevance') ? undefined : s,
              })}
              active={sort === s}
            >
              {label(`sort${s}`)}
            </Chip>
          ))}
        </nav>
      </div>

      {understood.length > 0 ? (
        <div
          className="flex flex-wrap items-center gap-2 px-4 text-xs"
          data-testid="search-understood"
        >
          <span className="text-gray-500">{label('understood')}</span>
          {understood.map((u) => (
            <span key={u} className="rounded-full bg-gray-100 px-2 py-0.5 text-gray-800">
              {u}
            </span>
          ))}
        </div>
      ) : null}

      {res.corrected.length > 0 ? (
        <p role="status" className="px-4 text-sm text-gray-700" data-testid="search-corrected">
          {res.corrected.map((c) => label('corrected', { from: c.from, to: c.to })).join(' ')}
        </p>
      ) : null}

      {res.look ? (
        <p role="status" className="px-4 text-sm text-gray-700" data-testid="search-look">
          {label('look', { word: res.look.word, rule: label(`lookRules.${res.look.id}`) })}
        </p>
      ) : null}

      {res.closest ? (
        <p role="status" className="px-4 text-sm text-gray-700" data-testid="search-closest">
          {label('closest')}
        </p>
      ) : null}

      <section aria-label={label('filters')} className="flex flex-col gap-2 px-4">
        {!fixedCategory && res.facets.categories.length > 1 ? (
          <div className="flex gap-2 overflow-x-auto pb-1" data-testid="facet-categories">
            {res.facets.categories.map((c) => (
              <Chip
                key={c.value}
                href={searchHref(base, query, {
                  category: query.category === c.value ? undefined : c.value,
                })}
                active={query.category === c.value}
              >
                {c.nameFa} ({toFaDigits(c.count)})
              </Chip>
            ))}
          </div>
        ) : null}
        {res.facets.colors.length > 1 ? (
          <div className="flex gap-2 overflow-x-auto pb-1" data-testid="facet-colors">
            {res.facets.colors.map((c) => (
              <Chip
                key={c.value}
                href={searchHref(base, query, {
                  color: query.color === c.value ? undefined : c.value,
                })}
                active={query.color === c.value}
              >
                {c.value}
              </Chip>
            ))}
          </div>
        ) : null}
        {res.facets.sizes.length > 1 ? (
          <div className="flex gap-2 overflow-x-auto pb-1" data-testid="facet-sizes">
            {res.facets.sizes.map((s) => (
              <Chip
                key={s.value}
                href={searchHref(base, query, {
                  size: query.size === s.value ? undefined : s.value,
                })}
                active={query.size === s.value}
              >
                {toFaDigits(s.value)}
              </Chip>
            ))}
          </div>
        ) : null}
        {filtered ? (
          <Link
            href={searchHref(base, query, {
              category: undefined,
              color: undefined,
              size: undefined,
              gender: undefined,
              fit: undefined,
            })}
            className="self-start text-xs text-brand-700"
          >
            {label('clearFilters')}
          </Link>
        ) : null}
      </section>

      {res.items.length === 0 ? (
        <p className="px-4 py-10 text-center text-gray-600" data-testid="search-empty">
          {label('empty')}
          <Link className="mt-4 block font-semibold text-brand-700" href="/stylist">
            {t('editorial.try')}
          </Link>
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 px-4 md:grid-cols-4" data-testid="search-grid">
          {res.items.map((hit, i) => (
            <HitCard
              key={hit.productId}
              hit={hit}
              position={(page - 1) * 24 + i + 1}
              logId={res.logId}
              eager={i < 2}
            />
          ))}
        </ul>
      )}
      {/* Only the first page carries a log id (ADR 0052: impressions are first-page ones). */}
      <RadarSeen logId={page === 1 ? res.logId : null} items={res.items} />

      {res.pageCount > 1 ? (
        <nav
          className="flex items-center justify-center gap-4 px-4 text-sm"
          aria-label={label('pageOf', { page: toFaDigits(page), count: toFaDigits(res.pageCount) })}
        >
          {page > 1 ? (
            <Link href={pageHref(page - 1)} className="text-brand-700">
              {label('prev')}
            </Link>
          ) : null}
          <span className="text-gray-600">
            {label('pageOf', { page: toFaDigits(page), count: toFaDigits(res.pageCount) })}
          </span>
          {page < res.pageCount ? (
            <Link href={pageHref(page + 1)} className="text-brand-700" data-testid="search-next">
              {label('next')}
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
