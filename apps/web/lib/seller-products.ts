import { type ProductListItem, catalogEndpoints } from '@stylist/contracts';
import { authedCall } from './api';

/** 1,000 products: a picker longer than this needs a server-side search. */
const MAX_PAGES = 20;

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
  return items.filter((p) => p.status !== 'ARCHIVED');
}
