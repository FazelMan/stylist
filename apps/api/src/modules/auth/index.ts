// Public surface of the auth module (CLAUDE.md rule 2).
export { AuthModule } from './auth.module';
export { AuthGuard, CurrentAuth } from './auth.guard';
export { TokenService, type AccessClaims } from './token.service';
export { ImpersonationService } from './impersonation.service';
export { UsersService } from './users.service';
export { PasswordService } from './password.service';
export { SMS_PROVIDER, type SmsProvider } from './sms/sms-provider';
export { FakeSmsProvider } from './sms/fake-sms.provider';
export type { AdminUserRow } from './users.service';
export { betaDeviceKey, fittingDigest, BETA_DEVICE_SECONDS } from './session.service';
