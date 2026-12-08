'use client';
import { type PublicProductCard, storefrontEndpoints } from '@stylist/contracts';
import { Button, useToast } from '@stylist/ui';
import { useState } from 'react';
import { api, messageOf } from '../../lib/api';
import { useTl } from './MarketContext';
import { ProductCard } from './ProductCard';

/** Server-rendered first page plus "more" pages fetched with the cursor. */
export function ProductGrid({
  slug,
  query,
  initial,
  initialCursor,
}: {
  slug: string;
  query: Record<string, string>;
  initial: PublicProductCard[];
  initialCursor: string | null;
}) {
  const toast = useToast();
  const tl = useTl();
  const [items, setItems] = useState(initial);
  const [cursor, setCursor] = useState(initialCursor);
  const [busy, setBusy] = useState(false);

  async function more() {
    if (!cursor) return;
    setBusy(true);
    try {
      const page = await api.call(storefrontEndpoints.products, undefined, {
        params: { slug },
        query: { ...query, cursor },
      });
      setItems((prev) => [...prev, ...page.items]);
      setCursor(page.nextCursor);
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ul className="grid grid-cols-2 gap-3 px-4 md:grid-cols-4" data-testid="storefront-grid">
        {items.map((p, i) => (
          <ProductCard key={p.id} slug={slug} product={p} eager={i < 2} />
        ))}
      </ul>
      {cursor ? (
        <div className="flex justify-center px-4">
          <Button variant="secondary" loading={busy} onClick={() => void more()}>
            {tl('storefront.loadMore')}
          </Button>
        </div>
      ) : null}
    </>
  );
}
