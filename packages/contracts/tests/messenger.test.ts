import { describe, expect, it } from 'vitest';
import {
  buildOrderText,
  channelLink,
  normalizeChannelValue,
  supportsPrefilledText,
} from '../src/messenger';

describe('normalizeChannelValue — phone-based channels', () => {
  it.each([
    ['09121234567', '989121234567'],
    ['9121234567', '989121234567'],
    ['+989121234567', '989121234567'],
    ['00989121234567', '989121234567'],
    ['۰۹۱۲۱۲۳۴۵۶۷', '989121234567'],
    ['٠٩١٢١٢٣٤٥٦٧', '989121234567'],
    ['۰۹۱۲ ۱۲۳ ۴۵ ۶۷', '989121234567'],
    ['0912-123-4567', '989121234567'],
    ['https://wa.me/989121234567', '989121234567'],
    ['wa.me/+989121234567', '989121234567'],
  ])('WHATSAPP %s → %s', (input, expected) => {
    expect(normalizeChannelValue('WHATSAPP', input)).toBe(expected);
  });

  it('accepts a foreign WhatsApp number only with an explicit country code', () => {
    expect(normalizeChannelValue('WHATSAPP', '+971501234567')).toBe('971501234567');
    expect(normalizeChannelValue('WHATSAPP', '00971501234567')).toBe('971501234567');
  });

  it.each(['02188776655', '0912123456', '12345', 'abc', '', '+1'])(
    'WHATSAPP rejects %s',
    (input) => {
      expect(normalizeChannelValue('WHATSAPP', input)).toBeNull();
    },
  );

  it.each([
    ['09121234567', '989121234567'],
    ['+989121234567', '989121234567'],
    ['۰۲۱۸۸۷۷۶۶۵۵', '982188776655'],
    ['021-88776655', '982188776655'],
    ['+982188776655', '982188776655'],
    ['tel:09121234567', '989121234567'],
  ])('PHONE %s → %s', (input, expected) => {
    expect(normalizeChannelValue('PHONE', input)).toBe(expected);
  });

  it.each(['0218877', '88776655', 'abc'])('PHONE rejects %s', (input) => {
    expect(normalizeChannelValue('PHONE', input)).toBeNull();
  });
});

describe('normalizeChannelValue — username-based channels', () => {
  it.each([
    ['TELEGRAM', '@my_shop', 'my_shop'],
    ['TELEGRAM', 'https://t.me/my_shop', 'my_shop'],
    ['TELEGRAM', 't.me/My_Shop/', 'My_Shop'],
    ['TELEGRAM', 'https://telegram.me/my_shop', 'my_shop'],
    ['INSTAGRAM', '@my.shop_1', 'my.shop_1'],
    ['INSTAGRAM', 'https://www.instagram.com/my.shop_1/', 'my.shop_1'],
    ['INSTAGRAM', 'instagram.com/myshop?igsh=abc', 'myshop'],
    ['BALE', '@myshop', 'myshop'],
    ['BALE', 'https://ble.ir/myshop', 'myshop'],
    ['EITAA', 'eitaa.com/myshop', 'myshop'],
    ['RUBIKA', 'https://rubika.ir/my_shop', 'my_shop'],
    ['TELEGRAM', '  @my_shop  ', 'my_shop'],
  ] as const)('%s %s → %s', (type, input, expected) => {
    expect(normalizeChannelValue(type, input)).toBe(expected);
  });

  it.each([
    ['TELEGRAM', 'abc'], // shorter than 5
    ['TELEGRAM', '1shop'], // must start with a letter
    ['TELEGRAM', 'my shop'],
    ['TELEGRAM', 'https://example.com/my_shop'],
    ['INSTAGRAM', '.myshop'],
    ['INSTAGRAM', 'my..shop'],
    ['INSTAGRAM', 'a'.repeat(31)],
    ['BALE', 'ab'],
    ['EITAA', 'فروشگاه'],
    ['RUBIKA', 'https://ble.ir/myshop'], // another messenger's link
    ['BALE', ''],
  ] as const)('%s rejects %s', (type, input) => {
    expect(normalizeChannelValue(type, input)).toBeNull();
  });
});

describe('channelLink', () => {
  const order = 'سلام، این محصول را می‌خواهم: مانتو — رنگ مشکی — سایز M — https://x.test/p/1';

  it('WhatsApp carries the prefilled order text', () => {
    expect(channelLink('WHATSAPP', '989121234567')).toBe('https://wa.me/989121234567');
    expect(channelLink('WHATSAPP', '989121234567', order)).toBe(
      `https://wa.me/989121234567?text=${encodeURIComponent(order)}`,
    );
  });

  it.each([
    ['TELEGRAM', 'my_shop', 'https://t.me/my_shop'],
    ['BALE', 'myshop', 'https://ble.ir/myshop'],
    ['EITAA', 'myshop', 'https://eitaa.com/myshop'],
    ['RUBIKA', 'my_shop', 'https://rubika.ir/my_shop'],
    ['INSTAGRAM', 'my.shop', 'https://instagram.com/my.shop'],
    ['PHONE', '982188776655', 'tel:+982188776655'],
  ] as const)('%s → %s, never with text', (type, value, expected) => {
    expect(channelLink(type, value)).toBe(expected);
    expect(channelLink(type, value, order)).toBe(expected);
  });

  it('only WhatsApp supports prefilled text (T3: others get a copy-text button)', () => {
    expect(supportsPrefilledText('WHATSAPP')).toBe(true);
    for (const type of ['TELEGRAM', 'BALE', 'EITAA', 'RUBIKA', 'PHONE', 'INSTAGRAM'] as const) {
      expect(supportsPrefilledText(type)).toBe(false);
    }
  });

  it('normalize then link works end to end from raw Persian input', () => {
    const value = normalizeChannelValue('WHATSAPP', '۰۹۱۲۱۲۳۴۵۶۷');
    expect(value && channelLink('WHATSAPP', value)).toBe('https://wa.me/989121234567');
  });
});

describe('buildOrderText', () => {
  it('uses the standard order text', () => {
    expect(
      buildOrderText({
        title: 'مانتو کتان',
        color: 'مشکی',
        size: 'M',
        productUrl: 'https://x.test/s/shop/p/1',
      }),
    ).toBe(
      'سلام، این محصول را می‌خواهم: مانتو کتان — رنگ مشکی — سایز M — https://x.test/s/shop/p/1',
    );
  });

  it('drops the color and size parts when they are not chosen', () => {
    expect(buildOrderText({ title: 'شال', productUrl: 'https://x.test/p/2' })).toBe(
      'سلام، این محصول را می‌خواهم: شال — https://x.test/p/2',
    );
  });
});
