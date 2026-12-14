import { type DynamicModule, Module } from '@nestjs/common';
import type { Env } from '../../config/env';
import { CreditsModule } from '../credits';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { DevSmsController } from './dev-sms.controller';
import { OtpService } from './otp.service';
import { PasswordService } from './password.service';
import { SessionService } from './session.service';
import { FakeSmsProvider } from './sms/fake-sms.provider';
import { SMS_PROVIDER } from './sms/sms-provider';
import { TokenService } from './token.service';
import { UsersService } from './users.service';

@Module({})
export class AuthModule {
  static register(env: Env): DynamicModule {
    const devOutbox = env.NODE_ENV !== 'production';
    return {
      module: AuthModule,
      // Credits: the USER_CREATED welcome grant when a user is created (Q142).
      imports: [CreditsModule],
      // AuthGuard is used by every module's controllers.
      global: true,
      controllers: devOutbox ? [AuthController, DevSmsController] : [AuthController],
      providers: [
        OtpService,
        PasswordService,
        SessionService,
        TokenService,
        UsersService,
        AuthGuard,
        FakeSmsProvider,
        { provide: SMS_PROVIDER, useExisting: FakeSmsProvider },
      ],
      exports: [AuthGuard, TokenService, UsersService, PasswordService, SMS_PROVIDER, FakeSmsProvider],
    };
  }
}
