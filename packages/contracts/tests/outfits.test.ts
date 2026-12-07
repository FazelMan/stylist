import { describe, expect, it } from 'vitest';
import {
  type OutfitColor,
  type OutfitProduct,
  buildOutfits,
  colorClass,
  templatesFor,
} from '../src';

const color = (name: string, sizes: string[] = ['M'], hex: string | null = null): OutfitColor => ({
  name,
  hex,
  sizes,
  minPriceRial: '1000000',
});

let n = 0;
function product(
  categoryId: string,
  colors: OutfitColor[],
  over: Partial<OutfitProduct> = {},
): OutfitProduct {
  n += 1;
  return {
    id: `p${String(n).padStart(3, '0')}`,
    title: categoryId,
    categoryId,
    gender: 'FEMALE',
    ageGroup: 'ADULT',
    attributes: [],
    colors,
    ...over,
  };
}

describe('templates and colors', () => {
  it('picks the most specific template', () => {
    expect(templatesFor('outer.manteau')[0]?.[0]).toContain('bottom.skirt');
    expect(templatesFor('outer.jacket')).toEqual(templatesFor('outer'));
    expect(templatesFor('top.tshirt')).toEqual(templatesFor('top'));
    expect(templatesFor('acc.bag')).toEqual([]);
  });

  it('classifies Persian color names and hex values', () => {
    expect(colorClass('مشکی', null).kind).toBe('NEUTRAL');
    expect(colorClass('سرمه‌ای', null).kind).toBe('NEUTRAL');
    expect(colorClass('جین روشن', null).kind).toBe('NEUTRAL');
    expect(colorClass('قرمز', null)).toEqual({ kind: 'HUE', hue: 0 });
    expect(colorClass('زرشکی', null)).toEqual({ kind: 'HUE', hue: 345 });
    expect(colorClass('رنگ خاص', null).kind).toBe('UNKNOWN');
    expect(colorClass('x', '#777777').kind).toBe('NEUTRAL');
    const green = colorClass('x', '#22aa22');
    expect(green.kind).toBe('HUE');
  });
});

describe('buildOutfits', () => {
  it('builds outfits from template slots, only with available items, no item twice', () => {
    const tee = product('top.tshirt', [color('سفید')]);
    const jeans = product('bottom.jeans', [color('آبی جین')]);
    const skirt = product('bottom.skirt', [color('مشکی')]);
    const trousers = product('bottom.trousers', [color('کرم')]);
    const soldOut = product('bottom.trousers', [color('مشکی', [])]);
    const jacket = product('outer.jacket', [color('مشکی')]);
    const outfits = buildOutfits(tee, null, [jeans, skirt, trousers, soldOut, jacket]);
    expect(outfits.length).toBeGreaterThanOrEqual(2);
    expect(outfits.length).toBeLessThanOrEqual(3);
    for (const o of outfits) {
      expect(o.items[0]?.productId).toBe(tee.id);
      for (const item of o.items) expect(item.sizes.length).toBeGreaterThan(0);
      expect(o.items.map((i) => i.productId)).not.toContain(soldOut.id);
    }
    const others = outfits.flatMap((o) => o.items.slice(1).map((i) => i.productId));
    expect(new Set(others).size).toBe(others.length);
  });

  it('chooses an available color of each item and the anchor color asked for', () => {
    const tee = product('top.tshirt', [color('سفید'), color('قرمز')]);
    const trousers = product('bottom.trousers', [color('سبز'), color('مشکی', []), color('کرم')]);
    const [o] = buildOutfits(tee, 'قرمز', [trousers]);
    expect(o?.items[0]?.color).toBe('قرمز');
    // Black is sold out; beige (neutral) beats green against red.
    expect(o?.items[1]?.color).toBe('کرم');
    expect(o?.facts).toContain('NEUTRAL_BASE');
  });

  it('a sold-out anchor color falls back to an available one; nothing available → none', () => {
    const tee = product('top.tshirt', [color('قرمز', []), color('سفید')]);
    const jeans = product('bottom.jeans', [color('آبی جین')]);
    expect(buildOutfits(tee, 'قرمز', [jeans])[0]?.items[0]?.color).toBe('سفید');
    const gone = product('top.tshirt', [color('سفید', [])]);
    expect(buildOutfits(gone, null, [jeans])).toEqual([]);
  });

  it('clashing hues and far formality stay under the floor', () => {
    const top = product('top.blouse', [color('سبز')], {
      attributes: [{ key: 'occasion', value: ['CEREMONY'] }],
    });
    const shorts = product('bottom.shorts', [color('بنفش')], {
      attributes: [{ key: 'occasion', value: ['SPORT'] }],
    });
    expect(buildOutfits(top, null, [shorts])).toEqual([]);
  });

  it('at most one patterned piece is preferred; shared style is a fact', () => {
    const top = product('top.shirt', [color('سفید')], {
      attributes: [
        { key: 'pattern', value: 'STRIPED' },
        { key: 'style_tags', value: ['کلاسیک'] },
      ],
    });
    const plain = product('bottom.trousers', [color('سرمه‌ای')], {
      attributes: [
        { key: 'pattern', value: 'SOLID' },
        { key: 'style_tags', value: ['کلاسیک'] },
      ],
    });
    const checked = product('bottom.trousers', [color('سرمه‌ای')], {
      attributes: [{ key: 'pattern', value: 'CHECKED' }],
    });
    const [best] = buildOutfits(top, null, [checked, plain]);
    expect(best?.items[1]?.productId).toBe(plain.id);
    expect(best?.facts).toEqual(
      expect.arrayContaining(['NEUTRAL_BASE', 'SAME_FORMALITY', 'SHARED_STYLE', 'ONE_PATTERN']),
    );
  });

  it('gender: a men item never joins a women outfit; unisex does', () => {
    const tee = product('top.tshirt', [color('سفید')]);
    const men = product('bottom.jeans', [color('آبی جین')], { gender: 'MALE' });
    const unisex = product('bottom.jeans', [color('مشکی')], { gender: 'UNISEX' });
    const ids = buildOutfits(tee, null, [men, unisex]).flatMap((o) =>
      o.items.map((i) => i.productId),
    );
    expect(ids).not.toContain(men.id);
    expect(ids).toContain(unisex.id);
  });

  it('age group: a kids piece never joins an adult outfit', () => {
    const tee = product('top.tshirt', [color('سفید')]);
    const kids = product('bottom.jeans', [color('آبی جین')], { ageGroup: 'KIDS' });
    const adult = product('bottom.jeans', [color('مشکی')]);
    const ids = buildOutfits(tee, null, [kids, adult]).flatMap((o) =>
      o.items.map((i) => i.productId),
    );
    expect(ids).not.toContain(kids.id);
    expect(ids).toContain(adult.id);
  });

  it('season: a summer and a winter piece rank below a same-season pair', () => {
    const tee = product('top.tshirt', [color('سفید')], {
      attributes: [{ key: 'season', value: 'SUMMER' }],
    });
    const winter = product('bottom.trousers', [color('مشکی')], {
      attributes: [{ key: 'season', value: 'WINTER' }],
    });
    const summer = product('bottom.trousers', [color('مشکی')], {
      attributes: [{ key: 'season', value: 'SUMMER' }],
    });
    const outfits = buildOutfits(tee, null, [winter, summer]);
    expect(outfits[0]?.items[1]?.productId).toBe(summer.id);
    const mixed = outfits.find((o) => o.items[1]?.productId === winter.id);
    if (mixed && outfits[0]) expect(mixed.score).toBeLessThan(outfits[0].score);
  });

  it('formality from occasion alone: an evening top skips casual jeans for formal trousers', () => {
    const top = product('top.blouse', [color('سفید')], {
      attributes: [{ key: 'occasion', value: ['FORMAL'] }],
    });
    const jeans = product('bottom.jeans', [color('آبی جین')]);
    const trousers = product('bottom.trousers', [color('مشکی')], {
      attributes: [{ key: 'occasion', value: ['FORMAL'] }],
    });
    expect(buildOutfits(top, null, [jeans, trousers])[0]?.items[1]?.productId).toBe(trousers.id);
  });

  it('a dress gets an outer layer; an accessory gets nothing', () => {
    const dress = product('one.dress', [color('مشکی')]);
    const coat = product('outer.coat', [color('کرم')]);
    expect(buildOutfits(dress, null, [coat])[0]?.items.map((i) => i.productId)).toEqual([
      dress.id,
      coat.id,
    ]);
    expect(buildOutfits(product('acc.bag', [color('مشکی')]), null, [coat])).toEqual([]);
  });

  it('is deterministic', () => {
    const tee = product('top.tshirt', [color('سفید')]);
    const pool = [
      product('bottom.jeans', [color('آبی جین')]),
      product('bottom.skirt', [color('مشکی')]),
      product('outer.jacket', [color('کرم')]),
    ];
    expect(buildOutfits(tee, null, pool)).toEqual(buildOutfits(tee, null, [...pool].reverse()));
  });
});
