// Owner, 1405/09/24: with no size given, every piece of an outfit comes in the same middle size
// where the shop has it (an XL hoodie came with M trousers).
import { describe, expect, it } from 'vitest';
import { preferredSize } from '../../src/modules/stylist/sizes';

describe('preferredSize', () => {
  it('letter sizes: L first, then M, XL…', () => {
    expect(preferredSize(['S', 'M', 'L', 'XL'])).toBe('L');
    expect(preferredSize(['M', 'XL'])).toBe('M');
    expect(preferredSize(['xl', '2xl'])).toBe('xl');
  });
  it('numeric sizes: the middle one', () => {
    expect(preferredSize(['30', '32', '34', '36', '38'])).toBe('34');
    expect(preferredSize(['40', '38'])).toBe('38');
  });
  it('free size and unknown labels', () => {
    expect(preferredSize(['FREE'])).toBe('FREE');
    expect(preferredSize(['کوچک'])).toBe('کوچک');
    expect(preferredSize([])).toBeUndefined();
  });
});
