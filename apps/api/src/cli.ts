// Operator CLI (Decision Q113): the only way to change a platform role or enroll admin TOTP.
//   pnpm --filter @stylist/api cli admin:set-role --phone 09121234567 --role SUPER_ADMIN
//   pnpm --filter @stylist/api cli admin:totp-enroll --phone 09121234567
// --phone may come from the ADMIN_PHONE env instead (`st run all`, so it is not in argv), and
// --create-user makes the user first, as a first OTP login would.
// The TOTP secret and otpauth URI are printed once, to this terminal only (never logged).
// M1.12 «AI در دسترس نیست», the platform's manual AI switch (Decision Q232), audited:
//   pnpm --filter @stylist/api cli ai:switch --off --phone <operator phone>   (or --on)
import 'reflect-metadata';
import { parseArgs } from 'node:util';
import { NestFactory } from '@nestjs/core';
import { phoneSchema } from '@stylist/contracts';
import { AppModule } from './app.module';
import { loadEnv } from './config/env';
import { SettingsService } from './infra/settings.service';
import { AdminAuthService, type PlatformRoleName } from './modules/admin';
import { AuditService } from './modules/audit';
import { UsersService } from './modules/auth';
import { base32 } from './modules/admin/totp';

const ROLES: readonly PlatformRoleName[] = ['USER', 'SUPPORT', 'SUPER_ADMIN'];
const USAGE = `usage:
  cli admin:set-role --phone <phone> --role USER|SUPPORT|SUPER_ADMIN [--create-user]
  cli admin:totp-enroll --phone <phone>
  cli ai:switch --off|--on --phone <SUPER_ADMIN phone>
`;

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
    } else {
      throw new Error(USAGE);
    }
  } finally {
    await app.close();
  }
}

main(process.argv.slice(2)).catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
