import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  type CreditSummary,
  type CreditsChanged,
  type ResponseOf,
  creditEndpoints,
  fakeCompleteBody,
  shopPaymentBody,
  userPaymentBody,
  marketAllows,
} from '@stylist/contracts';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { ENV, type Env } from '../../config/env';
import { IdempotencyService } from '../../infra/idempotency.service';
import { type AccessClaims, AuthGuard, CurrentAuth } from '../auth';
import { CreditsService, type WalletOwnerRef } from '../credits';
import { CurrentShop, type ShopAccess, ShopRole, ShopsService } from '../shops';
import { BillingService } from './billing.service';
import { CreditsChangedListener } from './credits-changed.listener';
import {
  FakeGateway,
  ORDER_FACILITATOR,
  PAYMENT_GATEWAY,
  type PaymentGateway,
} from './payment-gateway';

const SSE_HEARTBEAT_MS = 15_000;

/** Wallet reads for the panel and the account page (docs/07 §4: the balance is always shown). */
@Controller()
export class CreditsController {
  constructor(
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(CreditsChangedListener) private readonly listener: CreditsChangedListener,
  ) {}

  @Get('v1/shops/:shopId/credits')
  @ShopRole('VIEWER')
  async shopSummary(@CurrentShop() access: ShopAccess): Promise<CreditSummary> {
    return this.summary({ shopId: access.shopId });
  }

  @Get('v1/shops/:shopId/credits/ledger')
  @ShopRole('VIEWER')
  async shopLedger(
    @CurrentShop() access: ShopAccess,
    @Query('cursor') cursor: string | undefined,
  ): Promise<ResponseOf<typeof creditEndpoints.shopLedger>> {
    return this.credits.ledger(await this.credits.accountFor({ shopId: access.shopId }), {
      cursor,
    });
  }

  @Get('v1/me/credits')
  @UseGuards(AuthGuard)
  async mySummary(@CurrentAuth() auth: AccessClaims): Promise<CreditSummary> {
    return this.summary({ userId: auth.sub });
  }

  @Get('v1/me/credits/ledger')
  @UseGuards(AuthGuard)
  async myLedger(
    @CurrentAuth() auth: AccessClaims,
    @Query('cursor') cursor: string | undefined,
  ): Promise<ResponseOf<typeof creditEndpoints.myLedger>> {
    return this.credits.ledger(await this.credits.accountFor({ userId: auth.sub }), { cursor });
  }

  /**
   * Server-sent events: `credits.changed` for the caller's own wallet and the wallets of the
   * shops they belong to (current state first, then on every change). Clients fall back to a
   * 30-second poll when the stream drops (Q121).
   */
  @Get('v1/credits/stream')
  @UseGuards(AuthGuard)
  async stream(
    @CurrentAuth() auth: AccessClaims,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const shops = await this.shops.mine(auth.sub);
    const accounts = [await this.credits.accountFor({ userId: auth.sub })];
    for (const shop of shops) accounts.push(await this.credits.accountFor({ shopId: shop.id }));
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    let closed = false;
    const unsubscribers: (() => void)[] = [];
    const heartbeat = setInterval(() => {
      if (!closed) res.write(': ping\n\n');
    }, SSE_HEARTBEAT_MS);
    const close = (): void => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      for (const u of unsubscribers) u();
      res.end();
    };
    let chain: Promise<void> = Promise.resolve();
    const send = (accountId: string): void => {
      chain = chain
        .then(async () => {
          if (closed) return;
          const w = await this.credits.get(accountId);
          const event: CreditsChanged = {
            accountId: w.id,
            ownerType: w.ownerType,
            shopId: w.shopId,
            balance: w.balance,
            reserved: w.reserved,
            available: w.balance - w.reserved,
            frozen: w.frozen,
          };
          res.write(`event: credits.changed\ndata: ${JSON.stringify(event)}\n\n`);
        })
        .catch(() => {
          close();
        });
    };
    req.on('close', close);
    for (const id of accounts) {
      unsubscribers.push(
        this.listener.subscribe(id, () => {
          send(id);
        }),
      );
      send(id);
    }
  }

  private async summary(owner: WalletOwnerRef): Promise<CreditSummary> {
    const accountId = await this.credits.accountFor(owner);
    const [summary, plan] = await Promise.all([
      this.credits.summary(accountId),
      this.billing.activePlan(accountId),
    ]);
    return { ...summary, plan };
  }
}

/** Plans, packages and payments (Q117, Q122, Q123). */
@Controller()
export class BillingController {
  constructor(
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    @Inject(ORDER_FACILITATOR) private readonly facilitator: PaymentGateway,
    @Inject(ENV) private readonly env: Env,
    @Inject(ShopsService) private readonly shopsForMarket: ShopsService,
  ) {}

  @Get('v1/plans')
  async plans(): Promise<ResponseOf<typeof creditEndpoints.plans>> {
    const [plans, packages] = await Promise.all([this.billing.plans(), this.billing.packages()]);
    return { plans, packages, gateway: this.env.PAYMENT_GATEWAY };
  }

  /** Buying for a shop: OWNER only (Q122). */
  @Post('v1/shops/:shopId/payments')
  @ShopRole('OWNER')
  async shopPayment(
    @CurrentShop() access: ShopAccess,
    @Body(new ZodBodyPipe(shopPaymentBody)) body: z.output<typeof shopPaymentBody>,
    @Headers('idempotency-key') key: string | undefined,
  ): Promise<ResponseOf<typeof creditEndpoints.shopPayment>> {
    // M3.7: the rial gateway is for Iranian shops until a market's payment review [تأیید شود].
    if (!marketAllows(await this.shopsForMarket.marketOf(access.shopId), 'CREDIT_PURCHASE')) {
      throw new DomainError('MARKET_FEATURE_UNAVAILABLE');
    }
    return this.idempotency.run(`payments:shop:${access.shopId}`, key, body, () =>
      this.billing.start({ shopId: access.shopId }, body),
    );
  }

  @Post('v1/me/payments')
  @UseGuards(AuthGuard)
  async myPayment(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(userPaymentBody)) body: z.output<typeof userPaymentBody>,
    @Headers('idempotency-key') key: string | undefined,
  ): Promise<ResponseOf<typeof creditEndpoints.myPayment>> {
    return this.idempotency.run(`payments:user:${auth.sub}`, key, body, () =>
      this.billing.start({ userId: auth.sub }, body),
    );
  }

  /** The gateway sends the browser here; we redirect to the panel or account page. */
  @Get('v1/payments/callback/:gateway')
  async callback(
    @Param('gateway') gateway: string,
    @Query('Authority') authority: string | undefined,
    @Query('Status') status: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const url = await this.billing.callback(gateway, authority, status);
    res.redirect(302, url);
  }

  @Get('v1/payments/fake/:authority')
  async fakeView(
    @Param('authority') authority: string,
  ): Promise<ResponseOf<typeof creditEndpoints.fakePayment>> {
    return this.fake().view(authority);
  }

  @Post('v1/payments/fake/:authority/complete')
  @HttpCode(200)
  async fakeComplete(
    @Param('authority') authority: string,
    @Body(new ZodBodyPipe(fakeCompleteBody)) body: z.output<typeof fakeCompleteBody>,
  ): Promise<ResponseOf<typeof creditEndpoints.fakeComplete>> {
    return this.fake().complete(authority, body.result);
  }

  /**
   * The fake gateway's own endpoints exist only when the credits gateway or the order facilitator
   * is the fake (never in prod). Both fakes keep their state in the same Redis keys.
   */
  private fake(): FakeGateway {
    if (this.env.NODE_ENV === 'production' && !this.env.DEMO_MODE) {
      throw new DomainError('NOT_FOUND');
    }
    if (this.gateway instanceof FakeGateway) return this.gateway;
    if (this.facilitator instanceof FakeGateway) return this.facilitator;
    throw new DomainError('NOT_FOUND');
  }
}
