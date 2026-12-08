// M4.2 (ADR 0037): closet slots, product links and the capsule / trip planner.
import { describe, expect, it } from 'vitest';
import { type ClosetItem, parseProductLink, planCapsule, slotOfCategory } from '../src';

const item = (id: string, categoryId: string, colorName: string) =>
  ({ id, categoryId, colorName, slot: slotOfCategory(categoryId) }) as Pick<
    ClosetItem,
    'id' | 'slot' | 'categoryId' | 'colorName'
  >;

describe('closet', () => {
  it('maps categories to stylist slots', () => {
    expect(slotOfCategory('top.shirt')).toBe('TOP');
    expect(slotOfCategory('bottom.jeans')).toBe('BOTTOM');
    expect(slotOfCategory('one.dress')).toBe('DRESS');
    expect(slotOfCategory('outer.manteau')).toBe('OUTER');
    expect(slotOfCategory('acc.shoes')).toBe('SHOES');
    expect(slotOfCategory('acc.scarf')).toBe('SCARF');
    expect(slotOfCategory('acc.belt')).toBeNull();
  });

  it('reads only product links of a storefront on this platform', () => {
    expect(parseProductLink('https://stylist.ir/s/holiday-tricot/p/cm1abcd2345efgh')).toEqual({
      shopSlug: 'holiday-tricot',
      productId: 'cm1abcd2345efgh',
    });
    expect(parseProductLink('/s/holiday-tricot/p/cm1abcd2345efgh/')).not.toBeNull();
    expect(parseProductLink('https://digikala.com/product/123')).toBeNull();
    expect(parseProductLink('not a url at all')).toBeNull();
  });

  it('packs the fewest tops and bottoms for a trip, neutrals first, no day repeats the last', () => {
    const closet = [
      item('t1', 'top.shirt', 'قرمز'),
      item('t2', 'top.tshirt', 'سفید'),
      item('t3', 'top.blouse', 'مشکی'),
      item('b1', 'bottom.jeans', 'آبی'),
      item('b2', 'bottom.trousers', 'طوسی'),
      item('o1', 'outer.jacket', 'مشکی'),
      item('s1', 'acc.shoes', 'سفید'),
    ];
    const plan = planCapsule(closet, { days: 4, climate: 'MILD', occasion: 'TRAVEL' });
    // 2 tops × 2 bottoms = 4 outfits for 4 days; the neutral white and black tops are packed.
    expect(plan.combos).toBe(4);
    expect(plan.pack).toEqual(expect.arrayContaining(['t2', 't3', 'b1', 'b2', 'o1', 's1']));
    expect(plan.pack).not.toContain('t1');
    expect(plan.days).toHaveLength(4);
    for (let d = 1; d < plan.days.length; d++) {
      const [a, b] = [plan.days[d - 1]?.items ?? [], plan.days[d]?.items ?? []];
      expect(a[0] === b[0] && a[1] === b[1]).toBe(false);
    }
    expect(plan.missing).toEqual([]);
  });

  it('every pair appears once before any repeats (3 tops × 2 bottoms)', () => {
    const closet = ['t1', 't2', 't3'].map((id) => item(id, 'top.shirt', 'سفید'));
    closet.push(item('b1', 'bottom.jeans', 'آبی'), item('b2', 'bottom.jeans', 'مشکی'));
    const plan = planCapsule(closet, { days: 6, climate: 'MILD', occasion: 'CASUAL' });
    const pairs = plan.days.map((d) => d.items.join('+'));
    expect(new Set(pairs).size).toBe(6);
  });

  it('cold weather needs an outer layer; hot weather leaves knitwear at home', () => {
    const closet = [
      item('t1', 'top.knit', 'طوسی'),
      item('t2', 'top.tshirt', 'سفید'),
      item('b1', 'bottom.jeans', 'آبی'),
    ];
    expect(planCapsule(closet, { days: 3, climate: 'COLD', occasion: 'CASUAL' }).missing).toEqual([
      'OUTER',
    ]);
    const hot = planCapsule(closet, { days: 3, climate: 'HOT', occasion: 'CASUAL' });
    expect(hot.pack).not.toContain('t1');
  });

  it('an empty closet plans nothing and names what is missing', () => {
    const plan = planCapsule([], { days: 2, climate: 'COLD', occasion: 'CASUAL' });
    expect(plan.days).toEqual([]);
    expect(plan.missing.sort()).toEqual(['BOTTOM', 'OUTER', 'TOP']);
  });

  it('dresses alone make the days', () => {
    const plan = planCapsule([item('d1', 'one.dress', 'مشکی')], {
      days: 2,
      climate: 'MILD',
      occasion: 'PARTY',
    });
    expect(plan.days.map((d) => d.items)).toEqual([['d1'], ['d1']]);
    expect(plan.missing).toEqual([]);
  });
});
