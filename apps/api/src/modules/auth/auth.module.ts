import { type DynamicModule, Module } from '@nestjs/common';
import type { Env } from '../../config/env';
import { AuditModule } from '../audit';
import { CreditsModule } from '../credits';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { DevSmsController } from './dev-sms.controller';
import { ImpersonationService } from './impersonation.service';
import { OtpService } from './otp.service';
import { PasswordService } from './password.service';
import { SessionService } from './session.service';
import { FakeSmsProvider } from './sms/fake-sms.provider';
import { KavenegarSmsProvider } from './sms/kavenegar-sms.provider';
import { SMS_PROVIDER } from './sms/sms-provider';
import { TokenService } from './token.service';
import { UsersService } from './users.service';

@Module({})
export class AuthModule {
  static register(env: Env): DynamicModule {
    // The fake outbox (codes readable by tests and the dev panel) exists only with the fake provider.
    const fake = env.SMS_PROVIDER === 'fake';
    const devOutbox = fake && env.NODE_ENV !== 'production';
    return {
      module: AuthModule,
      // Credits: the USER_CREATED welcome grant when a user is created (Q142).
      // Audit: impersonation start and end (ADR 0081).
      imports: [CreditsModule, AuditModule],
      // AuthGuard is used by every module's controllers.
      global: true,
      controllers: devOutbox ? [AuthController, DevSmsController] : [AuthController],
      providers: [
        OtpService,
        PasswordService,
        SessionService,
        TokenService,
        UsersService,
        ImpersonationService,
        AuthGuard,
        ...(fake
          ? [FakeSmsProvider, { provide: SMS_PROVIDER, useExisting: FakeSmsProvider }]
          : [{ provide: SMS_PROVIDER, useClass: KavenegarSmsProvider }]),
      ],
      exports: [
        AuthGuard,
        ImpersonationService,
        TokenService,
        UsersService,
        PasswordService,
        SMS_PROVIDER,
        ...(fake ? [FakeSmsProvider] : []),
      ],
    };
  }
}
