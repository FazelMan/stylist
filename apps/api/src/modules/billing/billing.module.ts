import { AnalyticsModule } from '../analytics';
import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../config/env';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { AuditModule } from '../audit';
import { CreditsModule } from '../credits';
import { JobsModule } from '../jobs';
import { NotificationsModule } from '../notifications';
import { ShopsModule } from '../shops';
import { BillingController, CreditsController } from './billing.controller';
import { BillingService } from './billing.service';
import { ReferralsService } from './referrals.service';
import { CreditsChangedListener } from './credits-changed.listener';
import { ZarinpalGateway } from './zarinpal';
import { FakeGateway, NoGateway, ORDER_FACILITATOR, PAYMENT_GATEWAY } from './payment-gateway';
import { CreditsScheduler } from './credits.scheduler';

/**
 * Plans, payments and the HTTP surface of wallets (CLAUDE.md rule 2). Balances change only in
 * CreditsService; this module calls it. Credits cannot import shops (shops imports credits for
 * the welcome grant), so the wallet routes that need membership live here.
 */
@Module({
  imports: [
    AnalyticsModule,
    AuditModule,
    CreditsModule,
    JobsModule,
    NotificationsModule,
    ShopsModule,
  ],
  controllers: [CreditsController, BillingController],
  providers: [
    BillingService,
    ReferralsService,
    CreditsChangedListener,
    CreditsScheduler,
    {
      provide: PAYMENT_GATEWAY,
      inject: [ENV, REDIS],
      useFactory: (env: Env, redis: RedisLike) =>
        env.PAYMENT_GATEWAY === 'zarinpal'
          ? new ZarinpalGateway(env.ZARINPAL_MERCHANT_ID ?? '')
          : env.PAYMENT_GATEWAY === 'fake'
            ? new FakeGateway(redis, env)
            : new NoGateway(),
    },
    {
      provide: ORDER_FACILITATOR,
      inject: [ENV, REDIS],
      useFactory: (env: Env, redis: RedisLike) =>
        env.ORDER_PAYMENTS === 'fake' ? new FakeGateway(redis, env) : new NoGateway(),
    },
  ],
  exports: [BillingService, ReferralsService, CreditsChangedListener, ORDER_FACILITATOR],
})
export class BillingModule {}
