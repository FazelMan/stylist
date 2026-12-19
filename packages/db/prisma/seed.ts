import { publishPricing } from './commercial';
import path from 'node:path';
import { config } from 'dotenv';
import { createPrismaClient } from '../src/index';
import {
  AUTO_GRANT_RULE_SEED,
  CATEGORY_SEED,
  PERSONA_SEED,
  PLAN_SEED,
  SETTING_SEED,
} from '../src/seed-data';

// Root .env (development); values already in the environment (CI) win.
config({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const prisma = createPrismaClient(url);
  try {
    if (process.argv.includes('--publish-pricing')) {
      if (
        process.env.DEMO_MODE === 'true' ||
        process.env.DEMO_MODE === '1' ||
        process.env.PAYMENT_GATEWAY === 'fake'
      )
        throw new Error('Cannot publish live prices in a demo');
      const changed = await publishPricing(prisma);
      process.stdout.write(
        changed ? 'Commercial prices published.\n' : 'Prices already installed.\n',
      );
      return;
    }
    for (const c of CATEGORY_SEED) {
      await prisma.category.upsert({ where: { id: c.id }, create: c, update: c });
    }
    for (const p of PLAN_SEED) {
      const data = { ...p, features: p.features as object };
      await prisma.plan.upsert({ where: { code: p.code }, create: data, update: {} });
    }
    for (const [key, value] of Object.entries(SETTING_SEED)) {
      // Never overwrite an existing setting: SUPER_ADMIN may have changed it.
      await prisma.setting.upsert({
        where: { key },
        create: { key, value: value as object },
        update: {},
      });
    }
    for (const r of AUTO_GRANT_RULE_SEED) {
      // Created once; SUPER_ADMIN may change the amount later.
      await prisma.autoGrantRule.upsert({
        where: { id: r.id },
        create: { ...r, updatedBy: 'seed' },
        update: {},
      });
    }
    for (const p of PERSONA_SEED) {
      const data = {
        name: p.name,
        gender: p.gender,
        heightCm: p.heightCm,
        // personaDescriptionSchema codes (M1.7 ب, Q211); the studio describes the model in words.
        description: JSON.stringify(p.description),
        // Photo in apps/web/public/personas (display only; owner request 2026-12-08).
        imageKey: `library/${p.id}.webp`,
        source: 'SYNTHETIC' as const,
        shopId: null,
      };
      await prisma.modelPersona.upsert({
        where: { id: p.id },
        create: { id: p.id, ...data },
        update: data,
      });
    }
    process.stdout.write(
      `seed: ${CATEGORY_SEED.length} categories, ${PLAN_SEED.length} plans, ` +
        `${Object.keys(SETTING_SEED).length} settings, ${PERSONA_SEED.length} personas\n`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`${String(err)}\n`);
  process.exit(1);
});
