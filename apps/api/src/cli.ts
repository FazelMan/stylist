// Operator CLI (Decision Q113): the only way to change a platform role or enroll admin TOTP.
//   pnpm --filter @stylist/api cli admin:set-role --phone 09121234567 --role SUPER_ADMIN
//   pnpm --filter @stylist/api cli admin:totp-enroll --phone 09121234567
// The TOTP secret and otpauth URI are printed once, to this terminal only (never logged).
import 'reflect-metadata';
import { parseArgs } from 'node:util';
import { NestFactory } from '@nestjs/core';
import { phoneSchema } from '@stylist/contracts';
import { AppModule } from './app.module';
import { loadEnv } from './config/env';
import { AdminAuthService, type PlatformRoleName } from './modules/admin';
import { UsersService } from './modules/auth';
import { base32 } from './modules/admin/totp';

const ROLES: readonly PlatformRoleName[] = ['USER', 'SUPPORT', 'SUPER_ADMIN'];
const USAGE = `usage:
  cli admin:set-role --phone <phone> --role USER|SUPPORT|SUPER_ADMIN
  cli admin:totp-enroll --phone <phone>
`;

async function main(argv: string[]): Promise<void> {
  const [command, ...rest] = argv;
  const { values } = parseArgs({
    args: rest,
    options: { phone: { type: 'string' }, role: { type: 'string' } },
  });
  if (!command || !values.phone) throw new Error(USAGE);
  const phone = phoneSchema.parse(values.phone);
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
    const user = await users.findByPhone(phone);
    if (!user) throw new Error('no user with this phone; the user must log in once first');
    if (command === 'admin:set-role') {
      const role = values.role as PlatformRoleName | undefined;
      if (!role || !ROLES.includes(role)) throw new Error(USAGE);
      await admin.setRole(user.id, role, null);
      process.stdout.write(`role of ${user.id} is now ${role}\n`);
    } else if (command === 'admin:totp-enroll') {
      const { secret, uri } = await admin.enroll(user.id, user.id);
      process.stdout.write(`secret: ${base32(secret)}\nuri: ${uri}\n`);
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
