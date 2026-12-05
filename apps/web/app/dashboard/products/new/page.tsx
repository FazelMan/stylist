'use client';
import { catalogEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { useToast } from '@stylist/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ProductForm } from '../../../../components/products/ProductForm';
import { authedCall, messageOf } from '../../../../lib/api';
import { useShop } from '../../../../lib/dashboard-context';

export default function NewProductPage() {
  const shop = useShop();
  const router = useRouter();
  const toast = useToast();
  // One key per form: a retried submit never creates a second product (Q58).
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  return (
    <div className="flex flex-col gap-4">
      <Link href="/dashboard/products" className="text-sm text-brand-700 underline">
        {t('products.backToList')}
      </Link>
      <h1 className="text-xl font-bold">{t('products.new')}</h1>
      <section className="rounded-xl bg-white p-4 shadow-sm">
        <ProductForm
          submitLabel={t('products.create')}
          disabled={shop.role === 'VIEWER'}
          onSubmit={async (values) => {
            try {
              const p = await authedCall(catalogEndpoints.create, values, {
                params: { shopId: shop.id },
                headers: { 'idempotency-key': idempotencyKey },
              });
              toast.show(t('products.created'), 'success');
              router.push(`/dashboard/products/${p.id}?tab=variants`);
            } catch (err) {
              toast.show(messageOf(err), 'error');
            }
          }}
        />
      </section>
    </div>
  );
}
