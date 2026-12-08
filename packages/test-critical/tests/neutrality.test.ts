// Critical test — phase-2 M2.9 (ADR 0028), neutrality rule: no payment and no referral fee ever
// changes organic search ranking or «با چی ست کنم؟».
// 1. The organic ranking code (search ranking, index documents, shop score, clusters, outfits)
//    never names a referral, CPC, commission or billing field, nor imports the billing module.
// 2. The ranking functions give the same result when a product or shop carries such fields.
// (The search index mapping and every built query are checked for paid fields in
// search-public-only.test.ts, whose pattern includes referral, CPC and commission.)
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type OutfitProduct, buildOutfits, shopScore } from '@stylist/api/testing';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');

/** Anything that would let money reach a ranking. */
const MONEY =
  /referral|searchReferralCharge|cpc|commission|sponsor|ReferralsService|BillingService|from '\.\.\/billing'|@stylist\/api\/billing/i;

/** Whole files that only rank, index or build outfits. */
const RANKING_FILES = [
  'apps/api/src/modules/search/ranking.ts',
  'apps/api/src/modules/search/analysis.ts',
  'apps/api/src/modules/search/shop-score.ts',
  'apps/api/src/modules/search/search-indexer.service.ts',
  'apps/api/src/modules/search/clusters.service.ts',
  'packages/contracts/src/outfits.ts',
];

/** The part of a file between two markers (a method in a larger service). */
function section(path: string, start: string, end: string): string {
  const src = read(path);
  const from = src.indexOf(start);
  const to = src.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`markers not found in ${path}: ${start} … ${end}`);
  return src.slice(from, to);
}

describe('neutrality: no money in organic ranking (M2.9)', () => {
  it.each(RANKING_FILES)('%s names no referral, CPC, commission or billing field', (path) => {
    const hits = read(path)
      .split('\n')
      .filter((line) => MONEY.test(line) && !/^\s*(\/\/|\*|\/\*\*)/.test(line));
    expect(hits).toEqual([]);
  });

  it('the search service ranks without the billing module (only the click check is linked)', () => {
    const src = read('apps/api/src/modules/search/search.service.ts');
    expect(src).not.toMatch(/from '\.\.\/billing'|searchReferralCharge|ReferralsService/);
    // The one link to billing answers «was this a real search?» and never reads a fee.
    const link = read('apps/api/src/modules/search/search-referral.link.ts');
    expect(link).toMatch(/provideSearchRefCheck/);
    expect(link).not.toMatch(/accrue|summary|amountRial|pricing/);
  });

  it('«با چی ست کنم؟» reads only the catalog: the outfit path names no fee', () => {
    const outfits = section(
      'apps/api/src/modules/storefront/storefront.service.ts',
      'async outfits(',
      'async outfitFeedback(',
    );
    const candidates = section(
      'apps/api/src/modules/catalog/public-catalog.service.ts',
      'async outfitCandidates(',
      '\n  async ',
    );
    expect(outfits).not.toMatch(MONEY);
    expect(candidates).not.toMatch(MONEY);
    expect(outfits).not.toMatch(/this\.referrals/);
  });

  it('outfits are the same when products carry fee or sponsorship fields', () => {
    const color = (name: string) => ({
      name,
      hex: null,
      sizes: ['M', 'L'],
      minPriceRial: '9000000',
    });
    const product = (id: string, categoryId: string, colors: string[]): OutfitProduct => ({
      id,
      title: categoryId,
      categoryId,
      gender: 'FEMALE',
      ageGroup: 'ADULT',
      attributes: [],
      colors: colors.map(color),
    });
    const anchor = product('a1', 'outer.manteau', ['کرم']);
    const pool = [
      product('b1', 'bottom.jeans', ['آبی جین']),
      product('b2', 'bottom.pants', ['مشکی']),
      product('b3', 'bottom.skirt', ['سرمه‌ای']),
      product('s1', 'shoes.sneakers', ['سفید']),
      product('s2', 'shoes.flats', ['مشکی']),
      product('c1', 'acc.bag', ['قهوه‌ای']),
    ];
    const plain = buildOutfits(anchor, 'کرم', pool);
    expect(plain.length).toBeGreaterThan(0);
    // The least likely pieces pay the most: nothing may move.
    const paying = pool.map((p, i) => ({
      ...p,
      sponsored: true,
      referralChargeRial: String((pool.length - i) * 1_000_000),
      cpcRial: '500000',
      commissionBps: 3000,
    }));
    expect(buildOutfits(anchor, 'کرم', paying)).toEqual(plain);
  });

  it('the shop score is the same whatever the shop pays', () => {
    const now = new Date('2026-12-01T10:00:00Z');
    const input = {
      lastUpdate: new Date('2026-11-28T10:00:00Z'),
      avgHealth: 72,
      reports90d: 1,
      createdAt: new Date('2026-03-01T10:00:00Z'),
      now,
    };
    const paying = { ...input, referralTotalRial: 90_000_000n, sponsored: true, plan: 'PRO' };
    expect(shopScore(paying)).toBe(shopScore(input));
  });
});
