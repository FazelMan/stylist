'use client';
import { DetailFailure } from '../../../../components/DetailFailure';
import { type CategoryView, type ProductView, catalogEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Modal, Skeleton, toFaDigits, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { AiSuggestions } from '../../../../components/products/AiSuggestions';
import { AttributesEditor } from '../../../../components/products/AttributesEditor';
import { ImagesEditor } from '../../../../components/products/ImagesEditor';
import { MeasurementsEditor } from '../../../../components/products/MeasurementsEditor';
import { PhotoshootTab } from '../../../../components/photoshoot/PhotoshootTab';
import { SocialKit } from '../../../../components/products/SocialKit';
import { TwinPanel } from '../../../../components/products/TwinPanel';
import { ProductForm } from '../../../../components/products/ProductForm';
import { VariantsEditor } from '../../../../components/products/VariantsEditor';
import { SizeChartView } from '../../../../components/SizeChartView';
import { authedCall, messageOf } from '../../../../lib/api';
import { categoryLabel, useCategories } from '../../../../lib/catalog';
import { useShop } from '../../../../lib/dashboard-context';

const TABS = [
  'info',
  'variants',
  'measurements',
  'images',
  'attributes',
  'photoshoot',
  'share',
] as const;
type Tab = (typeof TABS)[number];

function HealthCard({ product }: { product: ProductView }) {
  const todo = product.health.items.filter((i) => !i.done);
  return (
    <section className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm" data-testid="health">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-medium">{t('products.healthTitle')}</h2>
        <span className="text-lg font-bold" data-testid="health-score">
          {toFaDigits(product.health.score)}٪
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-gray-100"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={product.health.score}
        aria-label={t('products.healthTitle')}
      >
        <div
          className="h-full bg-brand-600"
          style={{ width: `${String(product.health.score)}%` }}
        />
      </div>
      {product.sizeVerified ? (
        <p className="text-sm text-green-700">✓ {t('products.sizeVerified')}</p>
      ) : null}
      {todo.length === 0 ? (
        <p className="text-sm text-green-700">{t('products.healthDone')}</p>
      ) : (
        <>
          <details className="product-todo">
            <summary className="text-sm font-medium text-brand-700">
              {t('products.healthTodo')} · {toFaDigits(todo.length)}
            </summary>
            <ul className="list-disc ps-5 text-sm text-gray-700" data-testid="health-todo">
              {todo.map((i) => (
                <li key={i.item}>{t(`health.items.${i.item}`)}</li>
              ))}
            </ul>
          </details>
        </>
      )}
    </section>
  );
}

function ProductPage() {
  const shop = useShop();
  const toast = useToast();
  const [failure, setFailure] = useState<string | null>(null);
  const router = useRouter();
  const search = useSearchParams();
  const { id } = useParams<{ id: string }>();
  const categories = useCategories();
  const [product, setProduct] = useState<ProductView | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const tabParam = search.get('tab');
  const tab: Tab = (TABS as readonly string[]).includes(tabParam ?? '')
    ? (tabParam as Tab)
    : 'info';
  const readOnly = shop.role === 'VIEWER';
  const params = { shopId: shop.id, productId: id };

  const fetchProduct = useCallback(
    () =>
      authedCall(catalogEndpoints.get, undefined, { params: { shopId: shop.id, productId: id } }),
    [shop.id, id],
  );
  const reload = useCallback(async () => {
    setProduct(await fetchProduct());
  }, [fetchProduct]);

  useEffect(() => {
    let cancelled = false;
    fetchProduct()
      .then((p) => {
        if (!cancelled) setProduct(p);
      })
      .catch((err: unknown) => {
        if (!cancelled) setFailure(messageOf(err));
      });
    return () => {
      cancelled = true;
    };
  }, [fetchProduct]);

  async function setStatus(status: ProductView['status']) {
    setBusy(true);
    try {
      const p =
        status === 'ARCHIVED'
          ? await authedCall(catalogEndpoints.archive, undefined, { params })
          : await authedCall(catalogEndpoints.update, { status }, { params });
      setProduct(p);
      if (status === 'ACTIVE') toast.show(t('products.activated'), 'success');
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
      setConfirmArchive(false);
    }
  }

  if (failure) return <DetailFailure message={failure} back="/dashboard/products" />;
  if (!product || !categories) return <Skeleton className="h-60 w-full" />;
  const category: CategoryView | undefined = categories.find((c) => c.id === product.categoryId);

  return (
    <div className="flex flex-col gap-4">
      <Link href="/dashboard/products" className="text-sm text-brand-700 underline">
        {t('products.backToList')}
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-bold" data-testid="product-title">
          {product.title}
        </h1>
        <p className="text-sm text-gray-500">
          {categoryLabel(categories, product.categoryId)} ·{' '}
          <span data-testid="product-status">{t(`products.status.${product.status}`)}</span>
        </p>
      </div>
      {readOnly ? (
        <p className="rounded-lg bg-gray-100 p-3 text-sm text-gray-700">{t('products.readOnly')}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {product.status === 'DRAFT' ? (
            <Button loading={busy} onClick={() => void setStatus('ACTIVE')}>
              {t('products.activate')}
            </Button>
          ) : null}
          {product.status === 'ACTIVE' ? (
            <Button variant="secondary" loading={busy} onClick={() => void setStatus('DRAFT')}>
              {t('products.toDraft')}
            </Button>
          ) : null}
          {product.status === 'ARCHIVED' ? (
            <Button variant="secondary" loading={busy} onClick={() => void setStatus('DRAFT')}>
              {t('products.restore')}
            </Button>
          ) : (
            <Button
              variant="ghost"
              onClick={() => {
                setConfirmArchive(true);
              }}
            >
              {t('products.archive')}
            </Button>
          )}
        </div>
      )}
      <HealthCard product={product} />
      <nav
        role="tablist"
        aria-label={product.title}
        className="product-steps flex flex-wrap gap-1 border-b border-gray-200 pb-2"
      >
        {TABS.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => {
              router.replace(`/dashboard/products/${id}?tab=${key}`, { scroll: false });
            }}
            className="shrink-0 rounded-lg px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 aria-selected:bg-brand-50 aria-selected:font-medium aria-selected:text-brand-700"
          >
            {t(`products.tabs.${key}`)}
          </button>
        ))}
      </nav>
      <div role="tabpanel">
        {tab === 'info' ? (
          <section className="rounded-xl bg-white p-4 shadow-sm">
            <ProductForm
              key={product.updatedAt}
              initial={product}
              submitLabel={t('common.save')}
              disabled={readOnly}
              onSubmit={async (values) => {
                try {
                  setProduct(await authedCall(catalogEndpoints.update, values, { params }));
                  toast.show(t('common.saved'), 'success');
                } catch (err) {
                  toast.show(messageOf(err), 'error');
                }
              }}
            />
          </section>
        ) : null}
        {tab === 'variants' ? (
          <VariantsEditor
            product={product}
            shopId={shop.id}
            readOnly={readOnly}
            onSaved={setProduct}
          />
        ) : null}
        {tab === 'measurements' && category ? (
          <div className="flex flex-col gap-4">
            <section
              className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm"
              data-testid="product-size-chart"
            >
              <h2 className="font-medium">{t('sizeCharts.productTitle')}</h2>
              {product.sizeChart ? (
                <SizeChartView chart={product.sizeChart} digits={toFaDigits} />
              ) : (
                <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                  {t('sizeCharts.productMissing')}
                </p>
              )}
              {readOnly ? null : (
                <Link
                  href="/dashboard/products/size-charts"
                  className="text-sm text-brand-700 underline"
                >
                  {t('sizeCharts.importLink')}
                </Link>
              )}
            </section>
            <MeasurementsEditor
              key={`${product.categoryId}/${product.variants.length}/${product.updatedAt}`}
              product={product}
              category={category}
              shopId={shop.id}
              readOnly={readOnly}
              onSaved={setProduct}
            />
            <TwinPanel
              shopId={shop.id}
              productId={product.id}
              readOnly={readOnly}
              onApplied={() => void reload()}
            />
          </div>
        ) : null}
        {tab === 'images' ? (
          <ImagesEditor product={product} shopId={shop.id} readOnly={readOnly} onChanged={reload} />
        ) : null}
        {tab === 'attributes' ? (
          <div className="flex flex-col gap-4">
            <AiSuggestions
              shopId={shop.id}
              productId={product.id}
              readOnly={readOnly}
              onChanged={reload}
            />
            <AttributesEditor
              product={product}
              shopId={shop.id}
              readOnly={readOnly}
              onSaved={setProduct}
            />
          </div>
        ) : null}
        {tab === 'photoshoot' ? (
          <PhotoshootTab product={product} shopId={shop.id} readOnly={readOnly} />
        ) : null}
        {tab === 'share' ? (
          <SocialKit product={product} shopId={shop.id} shopSlug={shop.slug} shop={shop} />
        ) : null}
      </div>
      <Modal
        open={confirmArchive}
        title={t('products.archive')}
        closeLabel={t('common.close')}
        onClose={() => {
          setConfirmArchive(false);
        }}
      >
        <div className="flex flex-col gap-4 p-4">
          <p className="text-sm">{t('products.archiveConfirm')}</p>
          <div className="flex gap-2">
            <Button loading={busy} onClick={() => void setStatus('ARCHIVED')}>
              {t('products.archive')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setConfirmArchive(false);
              }}
            >
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default function ProductPageRoute() {
  return (
    <Suspense fallback={<Skeleton className="h-60 w-full" />}>
      <ProductPage />
    </Suspense>
  );
}
