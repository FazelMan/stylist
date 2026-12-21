'use client';
import { LayoutGrid, List, ImageOff } from 'lucide-react';
import {
  type CategoryView,
  PRODUCT_SORTS,
  type ProductListItem,
  type ProductStatus,
  catalogEndpoints,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, EmptyState, Input, Select, Skeleton, toFaDigits, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { CategorySelect } from '../../../components/products/CategorySelect';
import { authedCall, messageOf } from '../../../lib/api';
import { categoryLabel, useCategories } from '../../../lib/catalog';
import { useShop } from '../../../lib/dashboard-context';
import { shopMoney } from '../../../lib/market';

type Sort = (typeof PRODUCT_SORTS)[number];

/** ADR 0076: garments with measurement keys need the brand's size table (warning when missing). */
function needsChart(categories: CategoryView[] | null, categoryId: string): boolean {
  const c = categories?.find((x) => x.id === categoryId);
  return c !== undefined && c.measurementKeys.length > 0;
}

const STATUS_CLASS: Record<ProductStatus, string> = {
  DRAFT: 'bg-gray-100 text-gray-700',
  ACTIVE: 'bg-green-50 text-green-700',
  ARCHIVED: 'bg-amber-50 text-amber-800',
};

/** Product list (task 6): search, status and category filters, sorting, cursor pages. */
export default function ProductsPage() {
  const shop = useShop();
  const [gallery, setGallery] = useState(false);
  const toast = useToast();
  const categories = useCategories();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<ProductStatus | ''>('');
  const [categoryId, setCategoryId] = useState('');
  const [sort, setSort] = useState<Sort>('newest');
  const [items, setItems] = useState<ProductListItem[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  // Search waits for a pause in typing.
  useEffect(() => {
    const id = setTimeout(() => {
      setQuery(q.trim());
    }, 300);
    return () => {
      clearTimeout(id);
    };
  }, [q]);

  const fetchPage = useCallback(
    (after: string | null) => {
      const params: Record<string, string> = { sort };
      if (query) params.q = query;
      if (status) params.status = status;
      if (categoryId) params.categoryId = categoryId;
      if (after) params.cursor = after;
      return authedCall(catalogEndpoints.list, undefined, {
        params: { shopId: shop.id },
        query: params,
      });
    },
    [shop.id, query, status, categoryId, sort],
  );

  useEffect(() => {
    let cancelled = false;
    fetchPage(null)
      .then((page) => {
        if (cancelled) return;
        setItems(page.items);
        setCursor(page.nextCursor);
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [fetchPage, toast]);

  async function more() {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const page = await fetchPage(cursor);
      setItems((prev) => [...(prev ?? []), ...page.items]);
      setCursor(page.nextCursor);
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setLoadingMore(false);
    }
  }

  const canEdit = shop.role !== 'VIEWER';
  const filtered = Boolean(query || status || categoryId);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">{t('products.title')}</h1>
        <div className="catalog-switch flex rounded-xl border border-gray-200 bg-white">
          <Button
            size="icon"
            variant="ghost"
            aria-pressed={!gallery}
            aria-label={t('editorial.listMode')}
            onClick={() => {
              setGallery(false);
            }}
          >
            <List size={18} />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-pressed={gallery}
            aria-label={t('editorial.gridMode')}
            onClick={() => {
              setGallery(true);
            }}
          >
            <LayoutGrid size={18} />
          </Button>
        </div>
        {canEdit ? (
          <div className="flex gap-2">
            <Link
              href="/dashboard/products/import"
              className="inline-flex h-11 items-center rounded-lg border border-gray-300 bg-white px-3 text-sm"
            >
              {t('products.import')}
            </Link>
            <Link
              href="/dashboard/products/size-charts"
              className="inline-flex h-11 items-center rounded-lg border border-gray-300 bg-white px-3 text-sm"
            >
              {t('sizeCharts.title')}
            </Link>
            <Link
              href="/dashboard/products/new"
              className="inline-flex h-11 items-center rounded-lg bg-brand-600 px-3 text-sm font-medium text-white"
            >
              {t('products.new')}
            </Link>
          </div>
        ) : null}
      </div>
      <div className="grid grid-cols-1 gap-3 rounded-xl bg-white p-3 shadow-sm sm:grid-cols-2">
        <Input
          label={t('products.search')}
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
          }}
        />
        <Select
          label={t('products.statusFilter')}
          value={status}
          options={[
            { value: '', label: t('products.allStatuses') },
            { value: 'DRAFT', label: t('products.status.DRAFT') },
            { value: 'ACTIVE', label: t('products.status.ACTIVE') },
            { value: 'ARCHIVED', label: t('products.status.ARCHIVED') },
          ]}
          onChange={(e) => {
            setStatus(e.target.value as ProductStatus | '');
          }}
        />
        {categories ? (
          <CategorySelect
            categories={categories}
            value={categoryId}
            allowParents
            label={t('products.categoryFilter')}
            emptyLabel={t('products.allCategories')}
            onChange={setCategoryId}
          />
        ) : null}
        <Select
          label={t('products.sort')}
          value={sort}
          options={PRODUCT_SORTS.map((s) => ({ value: s, label: t(`products.sorts.${s}`) }))}
          onChange={(e) => {
            setSort(e.target.value as Sort);
          }}
        />
      </div>
      {items === null ? (
        <Skeleton className="h-40 w-full" />
      ) : items.length === 0 ? (
        <EmptyState title={filtered ? t('products.emptyFiltered') : t('products.empty')} />
      ) : (
        <ul
          className={
            gallery
              ? 'collection-grid grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4'
              : 'collection-list flex flex-col gap-2'
          }
          data-testid="product-list"
        >
          {items.map((p) => (
            <li key={p.id}>
              <Link
                href={`/dashboard/products/${p.id}`}
                className="flex items-center gap-3 rounded-xl bg-white p-3 shadow-sm hover:bg-gray-50"
                data-testid="product-row"
              >
                <div className="collection-thumb flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gray-100">
                  {p.thumbUrl ? (
                    // Signed URL of our own storage (docs/04 §3).
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      loading="lazy"
                      src={p.thumbUrl}
                      alt=""
                      className="size-full object-cover"
                    />
                  ) : (
                    <ImageOff
                      size={20}
                      aria-label={t('editorial.noPhoto')}
                      className="text-gray-500"
                    />
                  )}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="truncate font-medium">{p.title}</p>
                  <p className="truncate text-xs text-gray-500">
                    {categories ? categoryLabel(categories, p.categoryId) : ''}
                  </p>
                  <p className="flex flex-wrap items-center gap-x-2 text-xs text-gray-600">
                    <span className={`rounded px-1.5 py-0.5 ${STATUS_CLASS[p.status]}`}>
                      {t(`products.status.${p.status}`)}
                    </span>
                    <span>{t('products.variantCount', { count: toFaDigits(p.variantCount) })}</span>
                    <span>
                      {p.minPriceRial
                        ? t('products.priceFrom', {
                            price: shopMoney(BigInt(p.minPriceRial), shop.market),
                          })
                        : t('products.noPrice')}
                    </span>
                    <span>{t('products.health', { score: toFaDigits(p.healthScore) })}</span>
                    {!p.hasSizeChart && needsChart(categories, p.categoryId) ? (
                      <span
                        className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900"
                        data-testid="no-size-chart"
                      >
                        {t('sizeCharts.listMissing')}
                      </span>
                    ) : null}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {cursor ? (
        <Button variant="secondary" loading={loadingMore} onClick={() => void more()}>
          {t('products.loadMore')}
        </Button>
      ) : null}
    </div>
  );
}
