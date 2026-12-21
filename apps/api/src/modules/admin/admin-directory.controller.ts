import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import {
  type AdminImpersonateResponse,
  type AdminShopDetail,
  type AdminUserDetail,
  adminImpersonateBody,
  adminRoleBody,
  adminSuspendBody,
  adminWhiteLabelBody,
} from '@stylist/contracts';
import type { Request } from 'express';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { DomainError } from '../../common/domain-error';
import { type AccessClaims, CurrentAuth, ImpersonationService, UsersService } from '../auth';
import { CreditsService, auditRequest } from '../credits';
import { ProductsService } from '../catalog';
import { MembersService, ShopsService } from '../shops';
import { AdminAuthService } from './admin-auth.service';
import { requestMeta } from './admin-http';
import { AdminChange, AdminRead } from './admin.guards';

const ROLES = ['USER', 'SUPPORT', 'SUPER_ADMIN'] as const;
const STATUSES = ['DRAFT', 'ACTIVE', 'SUSPENDED'] as const;
const pick = <T extends string>(list: readonly T[], v: string | undefined): T | undefined =>
  list.find((x) => x === v);

/** Shops and users in the central console (M1.11 §3). Changes: SUPER_ADMIN with a step-up. */
@Controller('v1/admin')
export class AdminDirectoryController {
  constructor(
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(MembersService) private readonly members: MembersService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(AdminAuthService) private readonly admin: AdminAuthService,
    @Inject(ImpersonationService) private readonly impersonation: ImpersonationService,
  ) {}

  /**
   * ADR 0081: sign in as the shop's owner (read-only, 30 minutes, audited with the reason).
   * With several owners the earliest-sorted id is used, so the choice is stable.
   */
  @Post('shops/:shopId/impersonate')
  @HttpCode(200)
  @AdminChange()
  async impersonateShop(
    @CurrentAuth() auth: AccessClaims,
    @Param('shopId') shopId: string,
    @Body(new ZodBodyPipe(adminImpersonateBody)) body: z.output<typeof adminImpersonateBody>,
    @Req() req: Request,
  ): Promise<AdminImpersonateResponse> {
    await this.shops.adminGet(shopId);
    const [owner] = (await this.members.ownerIds(shopId)).sort();
    if (!owner) throw new DomainError('IMPERSONATION_NO_OWNER');
    return this.impersonation.start({
      adminId: auth.sub,
      userId: owner,
      shopId,
      reason: body.reason,
      client: requestMeta(req),
    });
  }

  /** ADR 0081: sign in as a user (never staff, never oneself). */
  @Post('users/:userId/impersonate')
  @HttpCode(200)
  @AdminChange()
  impersonateUser(
    @CurrentAuth() auth: AccessClaims,
    @Param('userId') userId: string,
    @Body(new ZodBodyPipe(adminImpersonateBody)) body: z.output<typeof adminImpersonateBody>,
    @Req() req: Request,
  ): Promise<AdminImpersonateResponse> {
    return this.impersonation.start({
      adminId: auth.sub,
      userId,
      shopId: null,
      reason: body.reason,
      client: requestMeta(req),
    });
  }

  @Get('shops')
  @AdminRead()
  listShops(
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.shops.adminSearch({ q, status: pick(STATUSES, status), cursor });
  }

  @Get('shops/:shopId')
  @AdminRead()
  async shop(@Param('shopId') shopId: string): Promise<AdminShopDetail> {
    const shop = await this.shops.adminGet(shopId);
    const [members, products, wallet] = await Promise.all([
      this.members.list(shopId),
      this.products.countsByStatus(shopId),
      this.credits.find({ shopId }),
    ]);
    return { ...shop, members, products, wallet: this.walletBrief(wallet) };
  }

  /** Suspends a shop (Q143): the storefront shows the suspension notice; seller data stays. */
  @Post('shops/:shopId/suspend')
  @HttpCode(200)
  @AdminChange()
  suspend(
    @CurrentAuth() auth: AccessClaims,
    @Param('shopId') shopId: string,
    @Body(new ZodBodyPipe(adminSuspendBody)) body: z.output<typeof adminSuspendBody>,
    @Req() req: Request,
  ) {
    return this.shops.setSuspended(
      shopId,
      true,
      body.reason,
      auth.sub,
      auditRequest(requestMeta(req)),
    );
  }

  /** M3.5 (ADR 0033): White Label and SLA tier; a change of who sees what brand, audited. */
  @Put('shops/:shopId/white-label')
  @AdminChange()
  whiteLabel(
    @CurrentAuth() auth: AccessClaims,
    @Param('shopId') shopId: string,
    @Body(new ZodBodyPipe(adminWhiteLabelBody)) body: z.output<typeof adminWhiteLabelBody>,
    @Req() req: Request,
  ) {
    return this.shops.setWhiteLabel(shopId, body, auth.sub, auditRequest(requestMeta(req)));
  }

  @Post('shops/:shopId/unsuspend')
  @HttpCode(200)
  @AdminChange()
  unsuspend(
    @CurrentAuth() auth: AccessClaims,
    @Param('shopId') shopId: string,
    @Body(new ZodBodyPipe(adminSuspendBody)) body: z.output<typeof adminSuspendBody>,
    @Req() req: Request,
  ) {
    return this.shops.setSuspended(
      shopId,
      false,
      body.reason,
      auth.sub,
      auditRequest(requestMeta(req)),
    );
  }

  @Get('users')
  @AdminRead()
  listUsers(
    @Query('q') q?: string,
    @Query('role') role?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.users.adminSearch({ q, role: pick(ROLES, role), cursor });
  }

  @Get('users/:userId')
  @AdminRead()
  async user(@Param('userId') userId: string): Promise<AdminUserDetail> {
    const user = await this.users.adminGet(userId);
    const [memberships, wallet] = await Promise.all([
      this.members.shopsOf(userId),
      this.credits.find({ userId }),
    ]);
    const names = await this.shops.namesOf(memberships.map((m) => m.shopId));
    return {
      ...user,
      shops: memberships.map((m) => ({
        shopId: m.shopId,
        name: names.get(m.shopId)?.name ?? m.shopId,
        slug: names.get(m.shopId)?.slug ?? '',
        role: m.role,
      })),
      wallet: this.walletBrief(wallet),
    };
  }

  /** Gives or takes SUPPORT (never SUPER_ADMIN; a SUPER_ADMIN's role is not changed here). */
  @Put('users/:userId/role')
  @AdminChange()
  async setRole(
    @CurrentAuth() auth: AccessClaims,
    @Param('userId') userId: string,
    @Body(new ZodBodyPipe(adminRoleBody)) body: z.output<typeof adminRoleBody>,
    @Req() req: Request,
  ) {
    await this.admin.setRoleFromConsole(userId, body.role, auth.sub, requestMeta(req));
    return this.users.adminGet(userId);
  }

  private walletBrief(
    w: { id: string; balance: number; reserved: number; frozen: boolean } | null,
  ): AdminShopDetail['wallet'] {
    return w
      ? { accountId: w.id, balance: w.balance, reserved: w.reserved, frozen: w.frozen }
      : null;
  }
}
