// Critical test — M4.1 (ADR 0036): training data for the domestic models (CLAUDE.md rule 7).
// - only shops whose signed contract permits training, recorded by the operator with its reference;
// - the seller's approved photos, and approved AI outputs whose feedback keeps `retainConsent`
//   and whose job had no person or persona reference;
// - never a shopper's photo or try-on output, never a pending or rejected image, never a URL;
// - every export is audited with the manifest's hash.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;
const stamp = String(Date.now()).slice(-7);
let operator = '';

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  operator = (await api.login('+989350004411')).userId;
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

let n = 0;
async function media(
  shopId: string,
  kind: 'ORIGINAL' | 'GENERATED',
  status: 'PENDING' | 'APPROVED' | 'PUBLISHED' | 'REJECTED',
  jobId: string | null = null,
) {
  n += 1;
  const row = await db.media.create({
    data: {
      shopId,
      kind,
      status,
      jobId,
      aiGenerated: kind === 'GENERATED',
      storageKey: `shops/${shopId}/media/train-${String(n)}.webp`,
      width: 900,
      height: 1200,
      bytes: 1000,
      sha256: `${stamp}${String(n)}`.padEnd(64, 'a'),
    },
  });
  return row.id;
}

async function job(
  shopId: string,
  type: 'STUDIO_DRESS' | 'CONSUMER_TRYON' | 'PHOTOSHOOT_SHOT',
  roles: string[],
  retain: boolean,
) {
  const row = await db.job.create({
    data: {
      shopId,
      type,
      status: 'SUCCEEDED',
      input: { refs: roles.map((role, i) => ({ mediaId: `m${String(i)}`, role })) },
      costCredits: 4,
    },
  });
  await db.feedback.create({
    data: {
      actor: type === 'CONSUMER_TRYON' ? 'SHOPPER' : 'MERCHANT',
      shopId,
      jobId: row.id,
      target: type === 'CONSUMER_TRYON' ? 'TRYON_RESULT' : 'STUDIO_RESULT',
      rating: 5,
      reasons: [],
      retainConsent: retain,
    },
  });
  return row.id;
}

describe('training data (M4.1)', () => {
  it('holds only consented shops, approved images and person-free approved outputs', async () => {
    const yes = await db.shop.create({
      data: { slug: `crit-train-y-${stamp}`, name: 'رضایت‌دار' },
    });
    const no = await db.shop.create({
      data: { slug: `crit-train-n-${stamp}`, name: 'بدون رضایت' },
    });

    // Consent needs the contract reference, and is audited.
    await expect(
      api.training.setConsent(yes.id, true, null, operator, 'قرارداد'),
    ).rejects.toThrow();
    await api.training.setConsent(yes.id, true, 'QR-1405-117', operator, 'بند ۹ قرارداد امضاشده');

    const photo = await media(yes.id, 'ORIGINAL', 'PUBLISHED');
    const approved = await media(yes.id, 'ORIGINAL', 'APPROVED');
    await media(yes.id, 'ORIGINAL', 'PENDING');
    await media(yes.id, 'ORIGINAL', 'REJECTED');
    // Studio output on a garment only, kept with consent: in.
    const kept = await media(
      yes.id,
      'GENERATED',
      'APPROVED',
      await job(yes.id, 'STUDIO_DRESS', ['GARMENT'], true),
    );
    // The same without retain consent: out.
    await media(
      yes.id,
      'GENERATED',
      'APPROVED',
      await job(yes.id, 'STUDIO_DRESS', ['GARMENT'], false),
    );
    // A persona (maybe a real person's likeness) or a person in the references: out.
    await media(
      yes.id,
      'GENERATED',
      'PUBLISHED',
      await job(yes.id, 'PHOTOSHOOT_SHOT', ['PERSONA', 'GARMENT'], true),
    );
    await media(
      yes.id,
      'GENERATED',
      'APPROVED',
      await job(yes.id, 'STUDIO_DRESS', ['PERSON', 'GARMENT'], true),
    );
    // A shopper's try-on, even with retain consent and an approved row: out.
    await media(
      yes.id,
      'GENERATED',
      'APPROVED',
      await job(yes.id, 'CONSUMER_TRYON', ['GARMENT'], true),
    );
    // A shop without the contract permission: nothing.
    await media(no.id, 'ORIGINAL', 'PUBLISHED');
    await media(
      no.id,
      'GENERATED',
      'APPROVED',
      await job(no.id, 'STUDIO_DRESS', ['GARMENT'], true),
    );

    const exp = await api.training.export(operator, 'آموزش LoRA نسخه ۱');
    const mine = exp.items.filter((i) => i.shopId === yes.id || i.shopId === no.id);
    expect(mine.map((i) => i.mediaId).sort()).toEqual([photo, approved, kept].sort());
    expect(mine.find((i) => i.mediaId === kept)?.source).toBe('APPROVED_GENERATED');
    expect(exp.items.some((i) => i.shopId === no.id)).toBe(false);
    // Keys and hashes only: no URL, no phone, no shopper anything.
    expect(exp.jsonl).not.toMatch(/https?:|X-Amz|\+98|09\d{9}|shopper|visual\//i);

    const audit = await db.auditLog.findFirst({
      where: { action: 'TRAINING_DATA_EXPORTED', targetId: exp.exportId },
    });
    expect(audit?.actorUserId).toBe(operator);
    expect((audit?.meta as { manifestSha256?: string }).manifestSha256).toBe(exp.manifestSha256);
    expect(
      await db.auditLog.count({
        where: { action: 'SHOP_TRAINING_CONSENT_CHANGED', shopId: yes.id },
      }),
    ).toBe(1);
  });

  it('a withdrawn permission removes the shop from the next export', async () => {
    const shop = await db.shop.create({ data: { slug: `crit-train-w-${stamp}`, name: 'لغو' } });
    await api.training.setConsent(shop.id, true, 'QR-1405-200', operator, 'قرارداد');
    const id = await media(shop.id, 'ORIGINAL', 'PUBLISHED');
    expect((await api.training.build()).items.some((i) => i.mediaId === id)).toBe(true);
    await api.training.setConsent(shop.id, false, null, operator, 'درخواست فروشنده');
    expect((await api.training.build()).items.some((i) => i.shopId === shop.id)).toBe(false);
    const row = await db.shop.findUniqueOrThrow({ where: { id: shop.id } });
    expect([row.trainingConsent, row.trainingConsentRef, row.trainingConsentAt]).toEqual([
      false,
      null,
      null,
    ]);
  });

  it('the database refuses a permission without its contract reference', async () => {
    const shop = await db.shop.create({ data: { slug: `crit-train-d-${stamp}`, name: 'قید' } });
    await expect(
      db.shop.update({ where: { id: shop.id }, data: { trainingConsent: true } }),
    ).rejects.toThrow(/shops_training_consent_check/);
  });
});
