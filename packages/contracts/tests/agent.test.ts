import { describe, expect, it } from 'vitest';
import { agentConfirmBody, agentPlanBody } from '../src/agent';

const address = {
  recipientName: 'سارا رضایی',
  phone: '09121112233',
  province: 'تهران',
  city: 'تهران',
  address: 'خیابان آزادی، کوچه یکم، پلاک ۱۲',
  postalCode: '۱۲۳۴۵۶۷۸۹۰',
};

describe('agent contracts (M4.4)', () => {
  it('a confirmation needs the literal true and the exact total in rial digits', () => {
    const ok = {
      ...address,
      shopSlug: 'maison-rose',
      expectedTotalRial: '45400000',
      confirm: true,
    };
    expect(agentConfirmBody.safeParse(ok).success).toBe(true);
    for (const bad of [
      { ...ok, confirm: false },
      { ...ok, confirm: 'true' },
      { ...ok, confirm: undefined },
      { ...ok, expectedTotalRial: '4540000.5' },
      { ...ok, expectedTotalRial: undefined },
    ]) {
      expect(agentConfirmBody.safeParse(bad).success).toBe(false);
    }
  });

  it('a plan has 1 to 12 lines of at most 5 each', () => {
    const line = { shopSlug: 'maison-rose', productId: 'cmx1234567', variantId: 'cmx7654321' };
    expect(agentPlanBody.parse({ lines: [line] }).lines[0]?.quantity).toBe(1);
    expect(agentPlanBody.safeParse({ lines: [] }).success).toBe(false);
    expect(agentPlanBody.safeParse({ lines: Array(13).fill(line) }).success).toBe(false);
    expect(agentPlanBody.safeParse({ lines: [{ ...line, quantity: 6 }] }).success).toBe(false);
  });
});
