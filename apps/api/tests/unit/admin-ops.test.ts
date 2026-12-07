import { describe, expect, it } from 'vitest';
import { sanitizeDetails } from '../../src/modules/admin/admin-reports.service';
import { costsByAdapter, qcMetrics } from '../../src/modules/jobs';

describe('costsByAdapter (M1.11 costs)', () => {
  it('sums days per adapter, with cost per PASS image and accept rate', () => {
    const rows = costsByAdapter([
      { day: '2026-12-01', adapter: 'openrouter', usd: '0.1000', attempts: 4, passed: 2 },
      { day: '2026-12-02', adapter: 'openrouter', usd: '0.0500', attempts: 2, passed: 1 },
      { day: '2026-12-01', adapter: 'apinex', usd: '0.0300', attempts: 3, passed: 0 },
    ]);
    expect(rows).toEqual([
      {
        adapter: 'apinex',
        usd: '0.0300',
        attempts: 3,
        passed: 0,
        usdPerPassed: null,
        acceptRate: 0,
      },
      {
        adapter: 'openrouter',
        usd: '0.1500',
        attempts: 6,
        passed: 3,
        usdPerPassed: '0.0500',
        acceptRate: 0.5,
      },
    ]);
  });

  it('keeps exact decimals (no float sums)', () => {
    const cells = Array.from({ length: 10 }, (_, i) => ({
      day: `2026-12-${String(i + 1).padStart(2, '0')}`,
      adapter: 'x',
      usd: '0.1',
      attempts: 1,
      passed: 1,
    }));
    expect(costsByAdapter(cells)[0]?.usd).toBe('1.0000');
  });

  it('returns nothing for no traces', () => {
    expect(costsByAdapter([])).toEqual([]);
  });
});

describe('qcMetrics (docs/06 §5)', () => {
  it('counts PASS as the positive prediction against publishable', () => {
    const l = (finalVerdict: string, publishable: boolean, qcConfigVersion = 'qc-1') => ({
      adapter: 'openrouter',
      qcConfigVersion,
      finalVerdict,
      publishable,
    });
    const rows = qcMetrics([
      l('PASS', true),
      l('PASS', true),
      l('PASS', false),
      l('BORDERLINE', true),
      l('FAIL', false),
      l('PASS', true, 'qc-2'),
    ]);
    expect(rows).toEqual([
      {
        adapter: 'openrouter',
        qcConfigVersion: 'qc-1',
        labeled: 5,
        truePositive: 2,
        falsePositive: 1,
        falseNegative: 1,
        precision: 2 / 3,
        recall: 2 / 3,
      },
      {
        adapter: 'openrouter',
        qcConfigVersion: 'qc-2',
        labeled: 1,
        truePositive: 1,
        falsePositive: 0,
        falseNegative: 0,
        precision: 1,
        recall: 1,
      },
    ]);
  });

  it('gives null where there is nothing to divide by', () => {
    const [row] = qcMetrics([
      { adapter: 'a', qcConfigVersion: 'q', finalVerdict: 'FAIL', publishable: false },
    ]);
    expect(row?.precision).toBeNull();
    expect(row?.recall).toBeNull();
  });
});

describe('sanitizeDetails (Q146)', () => {
  it('removes phone numbers in any digits and email addresses', () => {
    const out = sanitizeDetails('با ۰۹۱۲ ۳۴۵ ۶۷۸۹ یا 09123456789 یا a.b@mail.com تماس بگیرید');
    expect(out).not.toMatch(/\d{7,}/);
    expect(out).not.toContain('@');
    expect(out).not.toContain('۰۹۱۲');
  });

  it('keeps plain text and drops empty input', () => {
    expect(sanitizeDetails('عکس از سایت دیگری برداشته شده')).toBe('عکس از سایت دیگری برداشته شده');
    expect(sanitizeDetails(undefined)).toBeNull();
    expect(sanitizeDetails('   ')).toBeNull();
  });
});
