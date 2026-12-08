import { AsyncLocalStorage } from 'node:async_hooks';
import { DomainError } from '../common/domain-error';

/**
 * Prisma models that carry a `shopId` column (CLAUDE.md rule 3). Kept in sync with
 * packages/db/prisma/schema.prisma by a unit test.
 */
export const TENANT_MODELS: ReadonlySet<string> = new Set([
  'ShopMember',
  'MessengerChannel',
  'Product',
  'ProductAttribute',
  'Variant',
  'GarmentMeasurement',
  'Media',
  'ModelPersona',
  'IdentityPack',
  'BrandKit',
  'GarmentPhoto',
  'PhotoshootBatch',
  'PhotoshootSpec',
  'Job',
  'GenerationTrace',
  'Feedback',
  'CreditAccount',
  'ShopperPhoto',
  'OrderIntent',
  'SearchReferralCharge', // M2.9 (ADR 0028)
  'ReturnEvent', // M3.3 (ADR 0031)
  'GarmentTwin', // M4.3 (ADR 0038)
  'SaleEvent', // M3.3 (ADR 0031)
  'ApiUsage', // M3.5 (ADR 0033)
  'WooConnection',
  'SyncRun',
  'WebhookEvent',
  'WooCategoryMap',
  'AuditLog',
  'AbuseReport',
  'EvalLabel',
  'AnalyticsEvent',
  'SearchOutbox',
  'ProductClusterMember',
  'Order',
  'OrderItem',
  'WishlistItem',
  'ShopRating',
  'ShopDomain',
  'FeedSource',
  'FeedRun',
  'FeedCategoryMap',
  'ApiKey',
  'WebhookEndpoint',
  'WebhookDelivery',
  'WebhookOutbox',
  'ShopSite',
]);

/** The shop of the current PrismaService.forShop() transaction, if any. */
export const tenantContext = new AsyncLocalStorage<{ shopId: string }>();

const WHERE_OPERATIONS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'delete',
  'deleteMany',
  'upsert',
]);
const CREATE_OPERATIONS = new Set(['create', 'createMany', 'createManyAndReturn', 'upsert']);

type Args = Record<string, unknown> | undefined;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * shopId named by a where clause: `shopId` at the top level, or inside a compound unique key
 * whose name lists it (e.g. `shopId_userId`, `id_shopId`). Logical wrappers (AND, OR, NOT) do not
 * count: `{ NOT: { shopId } }` is not scoped to the shop.
 */
function whereShopId(where: unknown): { found: boolean; value: unknown } {
  if (!isRecord(where)) return { found: false, value: undefined };
  if ('shopId' in where) return { found: true, value: where.shopId };
  for (const [key, v] of Object.entries(where)) {
    if (key.split('_').includes('shopId') && isRecord(v) && 'shopId' in v) {
      return { found: true, value: v.shopId };
    }
  }
  return { found: false, value: undefined };
}

function fail(model: string, operation: string, why: string): never {
  throw new DomainError('TENANT_SCOPE_MISSING', { model, operation, why });
}

/**
 * Throws TENANT_SCOPE_MISSING unless a query on a tenant model names its shop: `where.shopId`
 * (or a compound key containing it) for reads, updates and deletes, and `data.shopId` for
 * creates. Inside forShop(), the shopId must be that shop (a plain string, not a filter).
 */
export function assertTenantScope(
  model: string | undefined,
  operation: string,
  args: Args,
  scopedShopId?: string,
): void {
  if (!model || !TENANT_MODELS.has(model)) return;
  const check = (value: unknown, what: string) => {
    if (scopedShopId !== undefined && value !== scopedShopId) {
      fail(model, operation, `${what} must equal the scoped shop`);
    }
    if (value !== null && typeof value !== 'string') fail(model, operation, `${what} not a value`);
  };

  if (WHERE_OPERATIONS.has(operation)) {
    const { found, value } = whereShopId(args?.where);
    if (!found) fail(model, operation, 'where.shopId missing');
    check(value, 'where.shopId');
  }
  if (CREATE_OPERATIONS.has(operation)) {
    const data = operation === 'upsert' ? args?.create : args?.data;
    const rows = Array.isArray(data) ? data : [data];
    for (const row of rows) {
      if (!isRecord(row) || !('shopId' in row)) fail(model, operation, 'data.shopId missing');
      check(row.shopId, 'data.shopId');
    }
  }
  // An update must never move a row to another shop.
  const update = operation === 'upsert' ? args?.update : args?.data;
  if (
    (operation.startsWith('update') || operation === 'upsert') &&
    isRecord(update) &&
    'shopId' in update
  ) {
    const { value } = whereShopId(args?.where);
    if (update.shopId !== value) fail(model, operation, 'data.shopId changes the shop');
  }
}
