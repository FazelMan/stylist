import { isDeepStrictEqual } from 'node:util';
import type { PrismaClient, Prisma } from '../src/index';
import { PLAN_SEED, SETTING_SEED } from '../src/seed-data';

// ADR 0065. Rial in storage. Never infer a live price from a demo plan.
export const release = 'credits-commercial-2026-12-16.1';
export const launchCosts = {
  STYLIST_PARSE: 1,
  CONSUMER_TRYON: 20,
  STUDIO_DRESS: 24,
  STUDIO_MODEL_CREATE: 6,
  STUDIO_PRODUCT_SHOT: 4,
  STUDIO_GARMENT_EXTRACT: 5,
  STUDIO_RESTYLE: 6,
  STUDIO_RACK: 6,
  PHOTOSHOOT_SHOT: 36,
  IDENTITY_PACK_CREATE: 24,
  ENRICH_ATTRIBUTES: 0,
};
export const launchPacks = [
  { id: 'buyer-20', credits: 20, priceRial: '1690000' },
  { id: 'buyer-60', credits: 60, priceRial: '4690000' },
  { id: 'buyer-160', credits: 160, priceRial: '11990000' },
];
export const launchPlans = [
  {
    code: 'STARTER',
    nameFa: 'پایه',
    monthlyCredits: 100,
    priceRialMonthly: 7990000n,
    discountPct: 2,
  },
  {
    code: 'PRO',
    nameFa: 'حرفه‌ای',
    monthlyCredits: 400,
    priceRialMonthly: 29990000n,
    discountPct: 5,
  },
];

export async function publishPricing(db: PrismaClient) {
  return db.$transaction(
    async (tx) => {
      if (await tx.setting.findUnique({ where: { key: release } })) return false;
      const before: Record<string, Prisma.InputJsonValue> = {};
      for (const [key, value] of Object.entries({
        'credits.costs': launchCosts,
        'credits.packages': launchPacks,
      })) {
        const old = await tx.setting.findUnique({ where: { key } });
        if (old) {
          const defaults = SETTING_SEED[key] as Record<string, unknown>;
          const matches =
            key === 'credits.packages'
              ? isDeepStrictEqual(old.value, defaults)
              : old.value &&
                typeof old.value === 'object' &&
                !Array.isArray(old.value) &&
                Object.entries(old.value).every(
                  ([k, v]) => v === defaults[k] || v === launchCosts[k as keyof typeof launchCosts],
                );
          if (!matches) throw new Error('Review custom rates before publishing ' + key);
          before[key] = old.value as Prisma.InputJsonValue;
        }
        await tx.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
      }
      for (const plan of launchPlans) {
        const old = await tx.plan.findUnique({ where: { code: plan.code } });
        const preset = PLAN_SEED.find((p) => p.code === plan.code);
        if (
          old &&
          (!preset ||
            !old.active ||
            old.priceRialMonthly !== preset.priceRialMonthly ||
            old.monthlyCredits !== preset.monthlyCredits ||
            old.discountPct !== preset.discountPct ||
            !isDeepStrictEqual(old.features, preset.features))
        )
          throw new Error('Review custom plan ' + plan.code);
        if (old)
          before[plan.code] = {
            priceRialMonthly: String(old.priceRialMonthly),
            monthlyCredits: old.monthlyCredits,
            discountPct: old.discountPct,
          };
        const data = { ...plan, features: { placeholder: false } };
        await tx.plan.upsert({ where: { code: plan.code }, create: data, update: data });
      }
      await tx.setting.create({ data: { key: release, value: true } });
      await tx.auditLog.create({
        data: {
          action: 'CREDITS_PRICING_CHANGED',
          targetType: 'Setting',
          targetId: release,
          meta: {
            before,
            after: {
              costs: launchCosts,
              packages: launchPacks,
              plans: launchPlans.map((p) => ({
                ...p,
                priceRialMonthly: String(p.priceRialMonthly),
              })),
            },
          },
        },
      });
      return true;
    },
    { isolationLevel: 'Serializable' },
  );
}
