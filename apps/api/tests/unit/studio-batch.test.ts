// M2.5 (ADR 0024): one product of a studio batch becomes an ordinary single-job body, so the batch
// runs exactly the same checks, prices and inputs as a single job.
import { createStudioJobBody, studioBatchBody } from '@stylist/contracts';
import { describe, expect, it } from 'vitest';
import { itemBody } from '../../src/modules/studio/studio-batch.service';

describe('studio batch item body', () => {
  it('each tool maps to a valid single-job body of the same tool', () => {
    const bodies = [
      { tool: 'PRODUCT_SHOT', productIds: ['a', 'b'], background: 'BRAND' },
      { tool: 'GARMENT_EXTRACT', productIds: ['a'], style: 'FLAT' },
      { tool: 'DRESS', productIds: ['a'], personaId: 'public-persona-f1' },
    ];
    for (const raw of bodies) {
      const batch = studioBatchBody.parse(raw);
      const item = itemBody(batch, 'a');
      expect(createStudioJobBody.parse(item)).toEqual(item);
      expect(item).toMatchObject({ tool: batch.tool, productId: 'a' });
    }
  });

  it('rejects duplicates, an empty batch, more than 30 products and tools without a batch form', () => {
    const many = Array.from({ length: 31 }, (_, i) => `p${String(i)}`);
    for (const bad of [
      { tool: 'PRODUCT_SHOT', productIds: ['a', 'a'], background: 'WHITE' },
      { tool: 'PRODUCT_SHOT', productIds: [], background: 'WHITE' },
      { tool: 'PRODUCT_SHOT', productIds: many, background: 'WHITE' },
      { tool: 'RESTYLE', productIds: ['a'] },
      { tool: 'MODEL_CREATE', productIds: ['a'] },
    ]) {
      expect(studioBatchBody.safeParse(bad).success).toBe(false);
    }
  });
});
