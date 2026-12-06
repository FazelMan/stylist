import { describe, expect, it } from 'vitest';
import { productImageAlt } from '../src/index';

describe('productImageAlt (M1.8 task 4)', () => {
  it('describes the image from title, category, color and confirmed attributes', () => {
    const alt = productImageAlt({
      title: 'پیراهن مردانه',
      categoryName: 'پیراهن',
      colorName: 'آبی',
      attributes: [
        { key: 'pattern', value: 'STRIPED' },
        { key: 'fit', value: 'SLIM' },
        { key: 'material', value: [{ name: 'نخ', pct: null }] },
        { key: 'occasion', value: ['OFFICE'] },
      ],
      n: 2,
    });
    expect(alt).toBe(
      'پیراهن مردانه، پیراهن، رنگ آبی، جنس نخ، فرم (فیت) جذب، طرح راه‌راه — تصویر ۲',
    );
  });

  it('skips unknown values and never exceeds 160 characters', () => {
    const alt = productImageAlt({
      title: 'ب'.repeat(300),
      attributes: [{ key: 'fit', value: 'NOT_A_VALUE' }],
      n: 12,
    });
    expect(alt.length).toBeLessThanOrEqual(160);
    expect(alt.endsWith('تصویر ۱۲')).toBe(true);
    expect(productImageAlt({ title: 'دامن', attributes: [], n: 1 })).toBe('دامن — تصویر ۱');
  });
});
