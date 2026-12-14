import { describe, expect, it } from 'vitest';
import { byPlace, diversify } from '../../src/modules/search/diversify';

const item = (shop: string, score: number) => ({ shop, score });
const order = (list: { shop: string; score: number }[]) =>
  diversify(
    list,
    (x) => x.shop,
    (x) => x.score,
  ).map((x) => `${x.shop}${String(x.score)}`);

describe('diversify (ADR 0057)', () => {
  it('a close result of another shop comes before the third result of one shop', () => {
    expect(
      order([item('h', 10), item('h', 9.9), item('h', 9.8), item('h', 9.7), item('r', 7)]),
    ).toEqual(['h10', 'h9.9', 'r7', 'h9.8', 'h9.7']);
  });

  it('a much weaker match never jumps a strong one of the same rank', () => {
    expect(order([item('h', 10), item('r', 1)])).toEqual(['h10', 'r1']);
  });

  it('keeps every item, and the plain order when every shop has one', () => {
    const list = [item('a', 3), item('b', 2), item('c', 1)];
    expect(order(list)).toEqual(['a3', 'b2', 'c1']);
  });

  it('applies the same rule to every shop (no shop is named)', () => {
    expect(order([item('r', 10), item('r', 9.9), item('r', 9.8), item('h', 7)])).toEqual([
      'r10',
      'r9.9',
      'h7',
      'r9.8',
    ]);
  });

  it('byPlace interleaves a list ordered without scores', () => {
    // Eight of one shop first, then another shop's: that one moves up from the ninth place.
    const list = [...Array<string>(8).fill('h'), 'r', 'r', 'r', 'r'].map((shop) => ({ shop }));
    const out = diversify(list, (x) => x.shop, byPlace(list.length)).map((x) => x.shop);
    expect(out.indexOf('r')).toBeLessThan(5);
    expect(out).toHaveLength(12);
  });
});
