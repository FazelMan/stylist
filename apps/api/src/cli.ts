// Operator CLI (Decision Q113): the only way to change a platform role or enroll admin TOTP.
//   pnpm --filter @stylist/api cli admin:set-role --phone 09121234567 --role SUPER_ADMIN
//   pnpm --filter @stylist/api cli admin:totp-enroll --phone 09121234567
//   pnpm --filter @stylist/api cli admin:set-password --phone 09121234567   (password on stdin, ADR 0049)
// --phone may come from the ADMIN_PHONE env instead (`st run all`, so it is not in argv), and
// --create-user makes the user first, as a first OTP login would.
// The TOTP secret and otpauth URI are printed once, to this terminal only (never logged).
// M1.12 «AI در دسترس نیست», the platform's manual AI switch (Decision Q232), audited:
//   pnpm --filter @stylist/api cli ai:switch --off --phone <operator phone>   (or --on)
// M3.4 layered try-on (ADR 0032), audited; PUBLIC is effective only with ≥ 70 % golden acceptance
// (scripts/layered_benchmark.py in the worker):
//   pnpm --filter @stylist/api cli tryon:multi --mode RESEARCH --shop <id> --phone <SUPER_ADMIN>
//   pnpm --filter @stylist/api cli tryon:multi --mode PUBLIC --report <layered_benchmark.json> --phone <...>
// M3.6 trend index (ADR 0034), SUPER_ADMIN, audited:
//   pnpm --filter @stylist/api cli trends:aggregate --from 2026-09-23 --to 2026-12-08 --phone <...>
//   pnpm --filter @stylist/api cli trends:report --season 1405-3 --phone <...>            (draft)
//   pnpm --filter @stylist/api cli trends:report --season 1405-3 --publish --reason "…" --phone <...>
//   pnpm --filter @stylist/api cli trends:dashboard --shop <id> --add|--remove --reason "…" --phone <...>
//   pnpm --filter @stylist/api cli markets:enable --market TR --on|--off --reason "…" --phone <...>
//   pnpm --filter @stylist/api cli markets:rate --currency TRY --rial 25000 --reason "…" --phone <...>
//   pnpm --filter @stylist/api cli markets:shop --shop <id> --market TR --reason "…" --phone <...>
// M4.1 domestic AI (ADR 0036), SUPER_ADMIN, audited:
//   pnpm --filter @stylist/api cli ai:domestic-only --on|--off --reason "…" --phone <...>
//   pnpm --filter @stylist/api cli training:consent --shop <id> --on --ref <contract> --reason "…" --phone <...>
//   pnpm --filter @stylist/api cli training:export --out manifest.jsonl --reason "…" --phone <...>
// M4.2 closet (ADR 0037), SUPER_ADMIN:
//   pnpm --filter @stylist/api cli closet:metric --month 2027-01 --phone <...>
//   pnpm --filter @stylist/api cli closet:enable --off --reason "…" --phone <...>
// M4.4 shopping agent (ADR 0039), SUPER_ADMIN:
//   pnpm --filter @stylist/api cli agent:metric --month 2027-01 --phone <...>
//   pnpm --filter @stylist/api cli agent:enable --off --reason "…" --phone <...>
// Stylist expert (ADR 0061), SUPER_ADMIN, audited; on only with WORKER_SCOPE=media_stylist:
//   pnpm --filter @stylist/api cli stylist:expert --on --reason "…" --phone <...>
// Feed from a file (M2.7 importer, ADR 0045 «Holiday»), SUPER_ADMIN, audited: makes the shop
// (owner: the operator) when the slug is new, keeps its feed PAUSED (the site is never fetched),
// writes the category map and runs the importer on the file:
//   pnpm --filter @stylist/api cli feeds:import-file --slug holiday --name "هالیدی" \
//     --site https://www.holiday-tricot.com/ --file feed.json --categories map.json \
//     --currency IRT --channel INSTAGRAM:holiday.co --publish --reason "…" --phone <...>
// --channel replaces the shop's order channels (publishing needs one); --publish makes it ACTIVE.
import 'reflect-metadata';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  channelInputSchema,
  currencySchema,
  featureChangeBody,
  featuresSchema,
  maskKey,
  marketSchema,
  personaDescriptionSchema,
  phoneSchema,
  putFeedBody,
  seasonKeySchema,
  tryonMultiConfigSchema,
} from '@stylist/contracts';
import { z } from 'zod';
import { AppModule } from './app.module';
import { type Env, loadEnv } from './config/env';
import { DomainError } from './common/domain-error';
import { AiAccountsService } from './infra/ai-accounts/ai-accounts.service';
import { ApinexRegistry } from './infra/apinex-registry';
import { FEATURES_KEY, FeaturesService } from './infra/features.service';
import { SettingsService } from './infra/settings.service';
import { AdminAuthService, type PlatformRoleName } from './modules/admin';
import {
  applyChange,
  assertFeatureTarget,
  featureEditor,
  switchOf,
} from './modules/admin/admin-features.controller';
import { AuditService } from './modules/audit';
import { PasswordService, UsersService } from './modules/auth';
import { base32 } from './modules/admin/totp';
import { TrendsService } from './modules/trends';
import { MarketsService } from './modules/markets';
import { TrainingService } from './modules/training';
import { AgentService } from './modules/agent';
import { StylistExpertService } from './modules/stylist';
import { ClosetService } from './modules/closet';
import { FeedsService } from './modules/integrations/feeds';
import { ChannelsService, ShopsService } from './modules/shops';
import { PersonaService } from './modules/studio';

const ROLES: readonly PlatformRoleName[] = ['USER', 'SUPPORT', 'SUPER_ADMIN'];
const USAGE = `usage:
  cli admin:set-role --phone <phone> --role USER|SUPPORT|SUPER_ADMIN [--create-user]
  cli admin:totp-enroll --phone <phone>
  cli admin:set-password --phone <phone>   (asks for the password; or one line on stdin)
  cli admin:clear-password --phone <phone>
  cli ai:switch --off|--on --phone <SUPER_ADMIN phone>
  cli tryon:multi --mode OFF|RESEARCH|PUBLIC [--shop <id>]... [--add] [--report <layered_benchmark output>] --phone <SUPER_ADMIN phone>
  cli trends:aggregate --from <YYYY-MM-DD> [--to <YYYY-MM-DD>] --phone <SUPER_ADMIN phone>
  cli trends:report --season <1405-3> [--publish --reason <text>] --phone <SUPER_ADMIN phone>
  cli trends:dashboard --shop <id> --add|--remove --reason <text> --phone <SUPER_ADMIN phone>
  cli markets:enable --market <IR|AF|TJ|IQ|TR> --on|--off --reason <text> --phone <SUPER_ADMIN phone>
  cli markets:rate --currency <AFN|TJS|IQD|TRY> --rial <decimal> --reason <text> --phone <SUPER_ADMIN phone>
  cli markets:shop --shop <id> --market <IR|AF|TJ|IQ|TR> --reason <text> --phone <SUPER_ADMIN phone>
  cli ai:domestic-only --on|--off --reason <text> --phone <SUPER_ADMIN phone>
  cli training:consent --shop <id> --on --ref <contract> | --off --reason <text> --phone <SUPER_ADMIN phone>
  cli training:export --out <file.jsonl> --reason <text> --phone <SUPER_ADMIN phone>
  cli closet:metric --month <YYYY-MM> --phone <SUPER_ADMIN phone>
  cli closet:enable --on|--off --reason <text> --phone <SUPER_ADMIN phone>
  cli agent:metric --month <YYYY-MM> --phone <SUPER_ADMIN phone>
  cli agent:enable --on|--off --reason <text> --phone <SUPER_ADMIN phone>
  cli stylist:expert --on|--off --reason <text> --phone <SUPER_ADMIN phone>
  cli feeds:import-file --slug <slug> --name <name> --site <url> --file <feed.json|xml|csv> --categories <map.json> [--currency IRR|IRT] [--channel TYPE:value] [--publish] --reason <text> --phone <SUPER_ADMIN phone>
  cli features:set --flag <tryon|photoshoot|woo|storefrontReports|publicSearch> --on|--off --reason <text> --phone <SUPER_ADMIN phone>
  cli ai-accounts:import-legacy --phone <SUPER_ADMIN phone>   (ADR 0075: env key and pool files into Vault)
  cli personas:import --shop <id> --name <name> --file <photo.webp> --description <json> --reason <text> --phone <SUPER_ADMIN phone>   (a fictional, AI-made model)
  cli features:switch --feature <key> [--shop <id> | --user <id>] --on|--off|--default --reason <text> --phone <SUPER_ADMIN phone>
`;

/**
 * ADR 0075: copies the pre-Vault APInex keys (APINEX_API_KEY and the encrypted pool files) into
 * AI accounts. The old files stay (rollback); a key already imported is skipped. Only masked
 * keys are printed.
 */
async function importLegacyAccounts(app: INestApplicationContext, actorId: string): Promise<void> {
  const accounts = app.get(AiAccountsService);
  const audit = app.get(AuditService);
  const legacy = await new ApinexRegistry().legacyKeys();
  let n = 0;
  for (const [i, entry] of legacy.entries()) {
    const name = entry.primary ? 'APInex (env)' : `APInex ${String(i + 1)}`;
    try {
      const account = await accounts.add({ provider: 'apinex', name, key: entry.key }, actorId);
      if (entry.paused) await accounts.update(account.id, { enabled: false }, actorId);
      await audit.record({
        actorUserId: actorId,
        shopId: null,
        action: 'AI_ACCOUNT_CHANGED',
        targetType: 'AiAccount',
        targetId: account.id,
        meta: { operation: 'import-legacy', via: 'cli', name },
      });
      n += 1;
      process.stdout.write(`imported ${account.maskedKey} (${account.health})\n`);
    } catch (err) {
      const code = err instanceof DomainError ? err.code : 'ERROR';
      process.stdout.write(`skipped ${maskKey(entry.key)}: ${code}\n`);
    }
  }
  process.stdout.write(`${String(n)} of ${String(legacy.length)} legacy keys imported\n`);
}

async function main(argv: string[]): Promise<void> {
  const [command, ...rest] = argv;
  const { values } = parseArgs({
    args: rest,
    options: {
      phone: { type: 'string' },
      role: { type: 'string' },
      'create-user': { type: 'boolean' },
      off: { type: 'boolean' },
      on: { type: 'boolean' },
      mode: { type: 'string' },
      shop: { type: 'string', multiple: true },
      report: { type: 'string' },
      add: { type: 'boolean' },
      remove: { type: 'boolean' },
      from: { type: 'string' },
      to: { type: 'string' },
      season: { type: 'string' },
      publish: { type: 'boolean' },
      reason: { type: 'string' },
      market: { type: 'string' },
      currency: { type: 'string' },
      rial: { type: 'string' },
      ref: { type: 'string' },
      out: { type: 'string' },
      month: { type: 'string' },
      flag: { type: 'string' },
      feature: { type: 'string' },
      user: { type: 'string' },
      default: { type: 'boolean' },
      slug: { type: 'string' },
      name: { type: 'string' },
      site: { type: 'string' },
      file: { type: 'string' },
      categories: { type: 'string' },
      channel: { type: 'string' },
      description: { type: 'string' },
    },
  });
  const rawPhone = values.phone ?? process.env.ADMIN_PHONE;
  if (!command || !rawPhone) throw new Error(USAGE);
  const phone = phoneSchema.parse(rawPhone);
  // No listeners or schedulers: this process only runs one command.
  const env = loadEnv({
    ...process.env,
    JOBS_LISTENER: 'false',
    CREDITS_SCHEDULER: 'false',
    OPS_SCHEDULER: 'false',
    RADAR_SCHEDULER: 'false',
  });
  // Nest types its options as a class, but documents and expects a plain object here.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
  const app = await NestFactory.createApplicationContext(AppModule.register(env), {
    logger: ['error'],
  });
  try {
    const users = app.get(UsersService);
    const admin = app.get(AdminAuthService);
    const user =
      command === 'admin:set-role' && values['create-user']
        ? await users.findOrCreateByPhone(phone)
        : await users.findByPhone(phone);
    if (!user) throw new Error('no user with this phone; the user must log in once first');
    if (command === 'admin:set-role') {
      const role = values.role as PlatformRoleName | undefined;
      if (!role || !ROLES.includes(role)) throw new Error(USAGE);
      // Idempotent, so `st run all` can call it on every start without filling the audit log.
      if ((await admin.role(user.id)) === role) {
        process.stdout.write(`role of ${user.id} is already ${role}\n`);
        return;
      }
      await admin.setRole(user.id, role, null);
      process.stdout.write(`role of ${user.id} is now ${role}\n`);
    } else if (command === 'admin:set-password' || command === 'admin:clear-password') {
      const passwords = app.get(PasswordService);
      if (command === 'admin:set-password') await passwords.set(user.id, await readPassword());
      else await passwords.clear(user.id);
      await app.get(AuditService).record({
        actorUserId: null,
        shopId: null,
        action: 'ADMIN_PASSWORD_CHANGED',
        targetType: 'User',
        targetId: user.id,
        meta: { via: 'cli', set: command === 'admin:set-password' },
      });
      process.stdout.write(
        command === 'admin:set-password'
          ? `password of ${user.id} is set\n`
          : `password of ${user.id} is removed\n`,
      );
    } else if (command === 'admin:totp-enroll') {
      const { secret, uri } = await admin.enroll(user.id, user.id);
      process.stdout.write(`secret: ${base32(secret)}\nuri: ${uri}\n`);
    } else if (command === 'ai:switch') {
      if (values.off === values.on) throw new Error(USAGE);
      if ((await admin.role(user.id)) !== 'SUPER_ADMIN') {
        throw new Error('only a SUPER_ADMIN may switch AI off or on');
      }
      const settings = app.get(SettingsService);
      const before = (await settings.raw('ai.disabled')) === true;
      const after = values.off === true;
      await settings.set('ai.disabled', after);
      await app.get(AuditService).record({
        actorUserId: user.id,
        shopId: null,
        action: 'SETTINGS_CHANGED',
        targetType: 'Setting',
        targetId: 'ai.disabled',
        meta: { before, after, via: 'cli' },
      });
      process.stdout.write(`AI is now ${after ? 'OFF' : 'ON'} (the API notices within 15 s)\n`);
    } else if (command === 'feeds:import-file') {
      await importFeedFile(app, user.id, values);
    } else if (command === 'features:set') {
      // Same flags as the console's settings/features, for a server without a TOTP-enrolled admin.
      const reason = (values.reason ?? '').trim();
      if (values.on === values.off || reason.length < 3) throw new Error(USAGE);
      if ((await admin.role(user.id)) !== 'SUPER_ADMIN') {
        throw new Error('only a SUPER_ADMIN may change feature flags');
      }
      const features = app.get(FeaturesService);
      const before = await features.get();
      const flag = values.flag ?? '';
      if (!Object.hasOwn(before, flag)) throw new Error(USAGE);
      const after = await features.setLegacy(
        featuresSchema.parse({ ...before, [flag]: values.on === true }),
      );
      await app.get(AuditService).record({
        actorUserId: user.id,
        shopId: null,
        action: 'SETTINGS_CHANGED',
        targetType: 'Setting',
        targetId: FEATURES_KEY,
        meta: { before, after, reason, via: 'cli' },
      });
      process.stdout.write(`${flag} is now ${values.on ? 'ON' : 'OFF'}\n`);
    } else if (command === 'features:switch') {
      // The console's /admin/features for a server without a TOTP step-up (ADR 0074): same
      // validation, same phone list, same audit record.
      await switchFeature(app, user.id, user.phone, env, values);
    } else if (command === 'tryon:multi') {
      if ((await admin.role(user.id)) !== 'SUPER_ADMIN') {
        throw new Error('only a SUPER_ADMIN may change the layered try-on');
      }
      const settings = app.get(SettingsService);
      const before = await settings.raw('tryon.multi');
      // --add keeps the shops already on the research list.
      const kept = values.add ? (tryonMultiConfigSchema.safeParse(before).data?.shopIds ?? []) : [];
      // The golden result comes only from the benchmark's own report, and only when it passed;
      // a later layered version invalidates it (tryonMultiOffered compares the version).
      const golden = values.report === undefined ? null : goldenReport(values.report);
      const previous = tryonMultiConfigSchema.safeParse(before).data;
      const after = tryonMultiConfigSchema.parse({
        mode: values.mode,
        shopIds: [...new Set([...kept, ...(values.shop ?? [])])],
        goldenAcceptance: golden?.rate ?? previous?.goldenAcceptance ?? null,
        goldenVersion: golden?.layered_version ?? previous?.goldenVersion ?? null,
        goldenItems: golden?.items ?? previous?.goldenItems ?? null,
      });
      await settings.set('tryon.multi', after);
      await app.get(AuditService).record({
        actorUserId: user.id,
        shopId: null,
        action: 'SETTINGS_CHANGED',
        targetType: 'Setting',
        targetId: 'tryon.multi',
        meta: { before: before ?? null, after, via: 'cli' },
      });
      process.stdout.write(`layered try-on: ${JSON.stringify(after)}\n`);
    } else if (command.startsWith('trends:')) {
      if ((await admin.role(user.id)) !== 'SUPER_ADMIN') {
        throw new Error('only a SUPER_ADMIN may run the trend index commands');
      }
      await trendsCommand(app.get(TrendsService), command, values, user.id);
    } else if (command.startsWith('markets:')) {
      if ((await admin.role(user.id)) !== 'SUPER_ADMIN') {
        throw new Error('only a SUPER_ADMIN may change the markets');
      }
      const markets = app.get(MarketsService);
      const reason = (values.reason ?? '').trim();
      if (reason.length < 3) throw new Error('--reason is required');
      if (command === 'markets:enable') {
        if (values.on === values.off) throw new Error(USAGE);
        const c = await markets.setEnabled(
          marketSchema.parse(values.market),
          values.on === true,
          user.id,
          reason,
        );
        process.stdout.write(`enabled markets: ${c.enabled.join(', ')}\n`);
      } else if (command === 'markets:rate') {
        await markets.setRate(
          currencySchema.parse(values.currency),
          values.rial ?? '',
          user.id,
          reason,
        );
        process.stdout.write(`rate of ${String(values.currency)} set\n`);
      } else if (command === 'markets:shop') {
        const shopId = values.shop?.[0];
        if (!shopId) throw new Error(USAGE);
        const r = await markets.setShopMarket(
          shopId,
          marketSchema.parse(values.market),
          user.id,
          reason,
        );
        process.stdout.write(`shop ${shopId}: ${r.before} → ${r.after}\n`);
      } else {
        throw new Error(USAGE);
      }
    } else if (command.startsWith('closet:')) {
      if ((await admin.role(user.id)) !== 'SUPER_ADMIN') {
        throw new Error('only a SUPER_ADMIN may run the closet commands');
      }
      const closet = app.get(ClosetService);
      if (command === 'closet:metric') {
        process.stdout.write(
          `${JSON.stringify(await closet.metric(values.month ?? ''), null, 2)}\n`,
        );
      } else if (command === 'closet:enable') {
        const reason = (values.reason ?? '').trim();
        if (values.on === values.off || reason.length < 3) throw new Error(USAGE);
        await closet.setEnabled(values.on === true, user.id, reason);
        process.stdout.write(`closet is now ${values.on ? 'ON' : 'OFF'}\n`);
      } else {
        throw new Error(USAGE);
      }
    } else if (command.startsWith('agent:')) {
      if ((await admin.role(user.id)) !== 'SUPER_ADMIN') {
        throw new Error('only a SUPER_ADMIN may run the agent commands');
      }
      const agent = app.get(AgentService);
      if (command === 'agent:metric') {
        process.stdout.write(
          `${JSON.stringify(await agent.metric(values.month ?? ''), null, 2)}\n`,
        );
      } else if (command === 'agent:enable') {
        const reason = (values.reason ?? '').trim();
        if (values.on === values.off || reason.length < 3) throw new Error(USAGE);
        await agent.setEnabled(values.on === true, user.id, reason);
        process.stdout.write(`agent is now ${values.on ? 'ON' : 'OFF'}\n`);
      } else {
        throw new Error(USAGE);
      }
    } else if (command === 'personas:import') {
      // A fictional model's full-length photo for one shop (owner request 2026-12-20): AI-made
      // and checked by the operator. A real person's photo never goes this way (consent form).
      if ((await admin.role(user.id)) !== 'SUPER_ADMIN') {
        throw new Error('only a SUPER_ADMIN may import shop models');
      }
      const shopId = values.shop?.[0];
      const reason = (values.reason ?? '').trim();
      if (!shopId || !values.name || !values.file || !values.description || reason.length < 3) {
        throw new Error(USAGE);
      }
      const description = personaDescriptionSchema.parse(JSON.parse(values.description));
      const persona = await app
        .get(PersonaService)
        .importSynthetic(shopId, values.name.trim(), description, readFileSync(values.file));
      await app.get(AuditService).record({
        actorUserId: user.id,
        shopId,
        action: 'PERSONA_IMPORTED',
        targetType: 'ModelPersona',
        targetId: persona.id,
        meta: { via: 'cli', reason, name: persona.name },
      });
      process.stdout.write(`persona ${persona.id} (${persona.name}) is ${persona.status}\n`);
    } else if (command === 'ai-accounts:import-legacy') {
      if ((await admin.role(user.id)) !== 'SUPER_ADMIN') {
        throw new Error('only a SUPER_ADMIN may import AI accounts');
      }
      await importLegacyAccounts(app, user.id);
    } else if (command === 'stylist:expert') {
      if ((await admin.role(user.id)) !== 'SUPER_ADMIN') {
        throw new Error('only a SUPER_ADMIN may switch the stylist expert');
      }
      const reason = (values.reason ?? '').trim();
      if (values.on === values.off || reason.length < 3) throw new Error(USAGE);
      await app.get(StylistExpertService).setEnabled(values.on === true, user.id, reason);
      process.stdout.write(`stylist expert is now ${values.on ? 'ON' : 'OFF'}\n`);
    } else if (command === 'ai:domestic-only' || command.startsWith('training:')) {
      if ((await admin.role(user.id)) !== 'SUPER_ADMIN') {
        throw new Error('only a SUPER_ADMIN may change the domestic AI settings');
      }
      const reason = (values.reason ?? '').trim();
      if (reason.length < 3) throw new Error('--reason is required');
      await domesticCommand(app, command, values, user.id, reason);
    } else {
      throw new Error(USAGE);
    }
  } finally {
    await app.close();
  }
}

/** M4.1 operator commands of the domestic AI (ADR 0036). */
async function domesticCommand(
  app: { get<T>(type: abstract new (...args: never[]) => T): T },
  command: string,
  values: { on?: boolean; off?: boolean; shop?: string[]; ref?: string; out?: string },
  actorUserId: string,
  reason: string,
): Promise<void> {
  if (command === 'ai:domestic-only') {
    if (values.on === values.off) throw new Error(USAGE);
    const settings = app.get(SettingsService);
    const key = 'ai.personal_images.domestic_only';
    const before = (await settings.raw(key)) === true;
    const after = values.on === true;
    await settings.set(key, after);
    await app.get(AuditService).record({
      actorUserId,
      shopId: null,
      action: 'AI_DOMESTIC_ONLY_CHANGED',
      targetType: 'Setting',
      targetId: key,
      meta: { before, after, reason, via: 'cli' },
    });
    process.stdout.write(
      after
        ? 'shopper photos now go only to domestic providers (the worker reads it for every job)\n'
        : 'shopper photos may go to every provider that allows them\n',
    );
  } else if (command === 'training:consent') {
    const shopId = values.shop?.[0];
    if (!shopId || values.on === values.off) throw new Error(USAGE);
    const r = await app
      .get(TrainingService)
      .setConsent(shopId, values.on === true, values.ref ?? null, actorUserId, reason);
    process.stdout.write(
      `training consent of ${shopId}: ${String(r.before)} → ${String(r.after)}\n`,
    );
  } else if (command === 'training:export') {
    if (!values.out) throw new Error(USAGE);
    const exp = await app.get(TrainingService).export(actorUserId, reason);
    writeFileSync(values.out, exp.jsonl, { encoding: 'utf8', mode: 0o600 });
    process.stdout.write(
      `${exp.exportId}: ${String(exp.items.length)} images of ${String(exp.shops)} shops, sha256 ${exp.manifestSha256}\n`,
    );
  } else {
    throw new Error(USAGE);
  }
}

/** M3.6 operator commands of the trend index (ADR 0034). */
async function trendsCommand(
  trends: TrendsService,
  command: string,
  values: {
    from?: string;
    to?: string;
    season?: string;
    publish?: boolean;
    reason?: string;
    shop?: string[];
    add?: boolean;
    remove?: boolean;
  },
  actorUserId: string,
): Promise<void> {
  const reason = (values.reason ?? '').trim();
  if (command === 'trends:aggregate') {
    const from = z.iso.date().parse(values.from);
    const to = z.iso.date().parse(values.to ?? values.from);
    for (let d = from; d <= to; d = nextDay(d)) {
      process.stdout.write(`${d}: ${String(await trends.aggregate(d))} cells\n`);
    }
  } else if (command === 'trends:report') {
    const season = seasonKeySchema.parse(values.season);
    if (values.publish) {
      if (reason.length < 3) throw new Error('--reason is required to publish');
      const report = await trends.publish(season, actorUserId, reason);
      process.stdout.write(`published ${season} (${String(report.rows.length)} rows)\n`);
    } else {
      const report = await trends.draft(season, actorUserId);
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    }
  } else if (command === 'trends:dashboard') {
    const shopId = values.shop?.[0];
    if (!shopId || values.add === values.remove || reason.length < 3) throw new Error(USAGE);
    await trends.grantDashboard(shopId, values.add === true, actorUserId, reason);
    process.stdout.write(`dashboard ${values.add ? 'granted to' : 'revoked from'} ${shopId}\n`);
  } else {
    throw new Error(USAGE);
  }
}

/** {feed category: platform leaf category id} from the operator's JSON file. */
const categoryMapFile = z.record(
  z.string().trim().min(1).max(300),
  z.string().trim().min(1).max(60),
);

async function switchFeature(
  app: INestApplicationContext,
  userId: string,
  phone: string | null,
  env: Env,
  values: {
    feature?: string;
    shop?: string[];
    user?: string;
    on?: boolean;
    off?: boolean;
    default?: boolean;
    reason?: string;
  },
): Promise<void> {
  const reason = (values.reason ?? '').trim();
  const modes = [values.on, values.off, values.default].filter((v) => v === true).length;
  const shopId = values.shop?.[0];
  if (modes !== 1 || reason.length < 3 || (values.shop?.length ?? 0) > 1) throw new Error(USAGE);
  if (shopId !== undefined && values.user !== undefined) throw new Error(USAGE);
  const role = await app.get(AdminAuthService).role(userId);
  if (!featureEditor(env, role, phone)) {
    throw new Error('only a SUPER_ADMIN listed in FEATURE_ADMIN_PHONES_SHA256 may switch features');
  }
  const body = featureChangeBody.parse({
    feature: values.feature,
    target:
      shopId !== undefined
        ? { kind: 'SHOP', id: shopId }
        : values.user !== undefined
          ? { kind: 'USER', id: values.user }
          : { kind: 'GLOBAL' },
    enabled: values.default ? null : values.on === true,
  });
  assertFeatureTarget(body);
  if (body.target.kind === 'SHOP') await app.get(ShopsService).byId(body.target.id);
  if (body.target.kind === 'USER') await app.get(UsersService).adminGet(body.target.id);
  const features = app.get(FeaturesService);
  const before = await features.state();
  await features.save(applyChange(before, body));
  await app.get(AuditService).record({
    actorUserId: userId,
    shopId: body.target.kind === 'SHOP' ? body.target.id : null,
    action: 'SETTINGS_CHANGED',
    targetType: 'Setting',
    targetId: FEATURES_KEY,
    meta: {
      feature: body.feature,
      target: body.target.kind,
      id: body.target.kind === 'GLOBAL' ? null : body.target.id,
      before: switchOf(before, body),
      after: body.enabled,
      reason,
      via: 'cli',
    },
  });
  const state = body.enabled === null ? 'DEFAULT' : body.enabled ? 'ON' : 'OFF';
  process.stdout.write(`${body.feature} for ${body.target.kind} is now ${state}\n`);
}

async function importFeedFile(
  app: INestApplicationContext,
  userId: string,
  values: {
    slug?: string;
    name?: string;
    site?: string;
    file?: string;
    categories?: string;
    currency?: string;
    channel?: string;
    publish?: boolean;
    reason?: string;
  },
): Promise<void> {
  const reason = (values.reason ?? '').trim();
  const { slug, name, site, file, categories } = values;
  if (!slug || !name || !site || !file || !categories || reason.length < 3) {
    throw new Error(USAGE);
  }
  if ((await app.get(AdminAuthService).role(userId)) !== 'SUPER_ADMIN') {
    throw new Error('only a SUPER_ADMIN may import a feed file');
  }
  const shops = app.get(ShopsService);
  const feeds = app.get(FeedsService);
  const existing = await shops.findBySlug(slug);
  const shopId = existing ? existing.id : (await shops.create(userId, { name, slug })).id;
  const currency = putFeedBody.shape.currency.parse(values.currency ?? 'IRR');
  // The site address is recorded, never fetched: the feed stays PAUSED (no scheduled run).
  await feeds.put(shopId, putFeedBody.parse({ url: site, format: 'AUTO', currency }), 'PAUSED');
  const maps = categoryMapFile.parse(JSON.parse(readFileSync(categories, 'utf8')));
  await feeds.putCategoryMaps(shopId, {
    maps: Object.entries(maps).map(([feedCategory, categoryId]) => ({ feedCategory, categoryId })),
  });
  if (values.channel) {
    const [type, ...rest] = values.channel.split(':');
    await app
      .get(ChannelsService)
      .replace(shopId, [channelInputSchema.parse({ type, value: rest.join(':') })]);
  }
  const body = readFileSync(file);
  const started = await feeds.start(shopId, { force: true, file: { body } });
  await feeds.idle();
  const run = await feeds.run(shopId, started.id);
  if (values.publish) {
    await shops.setPublished({ shopId, userId, role: 'OWNER' }, true);
  }
  await app.get(AuditService).record({
    actorUserId: userId,
    shopId,
    action: 'SETTINGS_CHANGED',
    targetType: 'FeedRun',
    targetId: run.id,
    meta: { via: 'cli', command: 'feeds:import-file', created: !existing, reason },
  });
  process.stdout.write(`${JSON.stringify({ shopId, created: !existing, run }, null, 2)}\n`);
}

/**
 * The password, never from argv (shell history, `ps`): typed twice without echo on a terminal,
 * otherwise the first line of stdin.
 */
async function readPassword(): Promise<string> {
  if (!process.stdin.isTTY) {
    let data = '';
    for await (const chunk of process.stdin) data += String(chunk);
    return data.split(/\r?\n/)[0] ?? '';
  }
  const ask = (prompt: string) =>
    new Promise<string>((resolve) => {
      process.stdout.write(prompt);
      const stdin = process.stdin;
      stdin.setRawMode(true);
      stdin.resume();
      let value = '';
      const onData = (buf: Buffer) => {
        for (const ch of buf.toString('utf8')) {
          if (ch === '\r' || ch === '\n') {
            stdin.setRawMode(false);
            stdin.pause();
            stdin.off('data', onData);
            process.stdout.write('\n');
            resolve(value);
            return;
          }
          if (ch === '\u0003') process.exit(130);
          if (ch === '\u007f') value = value.slice(0, -1);
          else value += ch;
        }
      };
      stdin.on('data', onData);
    });
  const first = await ask('password: ');
  const again = await ask('again: ');
  if (first !== again) throw new Error('the two passwords differ; nothing is changed');
  return first;
}

const nextDay = (d: string) =>
  new Date(Date.parse(`${d}T00:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10);

/** The JSON printed by apps/ai-worker/scripts/layered_benchmark.py; refused unless it passed. */
function goldenReport(file: string): { rate: number; layered_version: string; items: number } {
  const report = z
    .object({
      layered_version: z.string(),
      items: z.number().int(),
      rate: z.number().min(0).max(1),
      passes: z.boolean(),
    })
    .parse(JSON.parse(readFileSync(file, 'utf8')));
  if (!report.passes) throw new Error('the golden report did not pass; nothing is changed');
  return report;
}

main(process.argv.slice(2)).catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
