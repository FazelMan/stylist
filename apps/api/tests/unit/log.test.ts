import { describe, expect, it } from 'vitest';
import { maskPhone } from '../../src/common/log';

describe('maskPhone', () => {
  it('keeps only the last 4 digits', () => {
    expect(maskPhone('+989121234567')).toBe('***4567');
    expect(maskPhone('123')).toBe('****');
  });
});
