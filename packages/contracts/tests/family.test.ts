import { describe, expect, it } from 'vitest';
import type { StylistSlot } from '../src/stylist';
import { familyHarmony, coordinateLooks, familyInviteBody, maskPhone } from '../src/family';

const item = (id: string, slot: StylistSlot, categoryId: string, colorName: string) => ({
  id,
  slot,
  categoryId,
  colorName,
});

describe('family and couple styling (M4.6)', () => {
  it('rates colour harmony across two people', () => {
    expect(familyHarmony('سرمه‌ای', 'سرمه‌ای')).toBe(2);
    expect(familyHarmony('مشکی', 'سفید')).toBe(1);
    expect(familyHarmony('قرمز', 'زرشکی')).toBe(2);
    expect(familyHarmony('رنگ عجیب', 'قرمز')).toBe(0);
  });

  it('dresses both with one colour story, the same answer every time', () => {
    const mine = [
      item('m1', 'TOP', 'top.shirt', 'سفید'),
      item('m2', 'TOP', 'top.shirt', 'زرد'),
      item('m3', 'BOTTOM', 'bottom.trousers', 'سرمه‌ای'),
    ];
    const theirs = [
      item('t1', 'DRESS', 'one.dress', 'سرمه‌ای'),
      item('t2', 'DRESS', 'one.dress', 'نارنجی'),
      item('t3', 'SHOES', 'acc.shoes', 'سفید'),
    ];
    const a = coordinateLooks(mine, theirs, 'CASUAL');
    expect(a.me).toEqual(['m1', 'm3']);
    expect(a.them).toEqual(['t1', 't3']);
    expect(a.base).not.toBeNull();
    expect(coordinateLooks(mine, theirs, 'CASUAL')).toEqual(a);
    // What each still needs for a full outfit.
    expect(a.missing.me).toEqual(['SHOES']);
    expect(a.missing.them).toEqual([]);
  });

  it('leaves out what does not suit the occasion and says what is missing', () => {
    const mine = [item('m1', 'BOTTOM', 'bottom.shorts', 'مشکی')];
    const r = coordinateLooks(mine, [], 'OFFICE');
    expect(r.me).toEqual([]);
    expect(r.missing.me).toEqual(['TOP', 'BOTTOM', 'SHOES']);
    expect(r.base).toBeNull();
  });

  it('accepts an Iranian mobile only and masks it for the inviter', () => {
    expect(familyInviteBody.safeParse({ phone: '+989121234567', relation: 'PARTNER' }).success).toBe(
      true,
    );
    expect(familyInviteBody.safeParse({ phone: '123', relation: 'PARTNER' }).success).toBe(false);
    expect(familyInviteBody.safeParse({ phone: '+989121234567', relation: 'FRIEND' }).success).toBe(
      false,
    );
    expect(maskPhone('+989121234567')).toBe('…4567');
  });
});
