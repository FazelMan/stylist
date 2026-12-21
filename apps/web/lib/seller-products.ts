import { type ProductListItem, catalogEndpoints } from '@stylist/contracts';
import { authedCall } from './api';

/**
 * 5,000 products. Holiday alone has ~1,900 on its site: at the old cap of 1,000 a product synced
 * early (older `updatedAt`) could not be chosen at all. Past this the pickers need the server-side
 * search (`q`) instead of a full list.
 */
const MAX_PAGES = 100;

/**
 * Every product of the shop for the studio's pickers, last edited first, without the archived.
 * The list is paged (50 at most): with the first page alone, 167 of Holiday's 217 products could
 * not be chosen.
 */
export async function allProducts(shopId: string): Promise<ProductListItem[]> {
  const items: ProductListItem[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const r: { items: ProductListItem[]; nextCursor: string | null } = await authedCall(
      catalogEndpoints.list,
      undefined,
      {
        params: { shopId },
        query: { limit: '50', sort: 'updated', ...(cursor ? { cursor } : {}) },
      },
    );
    items.push(...r.items);
    cursor = r.nextCursor;
    if (!cursor) break;
  }
  // A sync running meanwhile moves products between pages of the `updated` order: keep one of each.
  const seen = new Set<string>();
  return items.filter((p) => p.status !== 'ARCHIVED' && !seen.has(p.id) && seen.add(p.id));
}
