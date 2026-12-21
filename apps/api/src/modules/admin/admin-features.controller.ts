import { createHash } from 'node:crypto';
import { Body, Controller, Get, Inject, Put, Req } from '@nestjs/common';
import {
  type AdminFeaturesView,
  FEATURES,
  type FeatureChangeBody,
  type FeatureState,
  featureChangeBody,
  featureDefault,
  featureInfo,
  resolveFeature,
} from '@stylist/contracts';
import type { Request } from 'express';
import { DomainError } from '../../common/domain-error';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { ENV, type Env } from '../../config/env';
import { FEATURES_KEY, FeaturesService } from '../../infra/features.service';
import { AuditService } from '../audit';
import { type AccessClaims, CurrentAuth, UsersService } from '../auth';
import { auditRequest } from '../credits';
import { ShopsService } from '../shops';
import { requestMeta } from './admin-http';
import { AdminChange, AdminRead } from './admin.guards';

/**
 * Feature switches per platform, shop and user (ADR 0074). Reading: SUPPORT. Changing: SUPER_ADMIN
 * with a step-up, and when FEATURE_ADMIN_PHONES_SHA256 is set only those phones.
 */
@Controller('v1/admin/features')
export class AdminFeaturesController {
  constructor(
    @Inject(FeaturesService) private readonly features: FeaturesService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get()
  @AdminRead()
  async view(@CurrentAuth() auth: AccessClaims): Promise<AdminFeaturesView> {
    const state = await this.features.state();
    const shops = await this.shops.adminSearch({ limit: 100 });
    const users = await Promise.all(
      Object.keys(state.users).map((id) => this.users.adminGet(id).catch(() => null)),
    );
    return {
      features: FEATURES.map((f) => ({
        ...f,
        targets: [...f.targets],
        missing: [...f.missing],
        defaultOn: featureDefault(f.key),
        globalOn: resolveFeature(state, f.key),
        globalSet: state.global[f.key] !== undefined,
      })),
      shops: shops.items.map((s) => ({
        id: s.id,
        name: s.name,
        switches: state.shops[s.id] ?? {},
        effective: Object.fromEntries(
          FEATURES.filter((f) => f.targets.includes('SHOP')).map((f) => [
            f.key,
            resolveFeature(state, f.key, { shopId: s.id }),
          ]),
        ),
      })),
      users: users.flatMap((u) =>
        u ? [{ id: u.id, phone: u.phone, name: u.name, switches: state.users[u.id] ?? {} }] : [],
      ),
      canEdit: await this.mayEdit(auth),
    };
  }

  @Put()
  @AdminChange()
  async change(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(featureChangeBody)) body: FeatureChangeBody,
    @Req() req: Request,
  ): Promise<AdminFeaturesView> {
    if (!(await this.mayEdit(auth))) throw new DomainError('FEATURE_ADMIN_ONLY');
    const { target, feature, enabled } = body;
    assertFeatureTarget(body);
    // The shop or user must exist: a switch for an unknown id would sit unused.
    if (target.kind === 'SHOP') await this.shops.byId(target.id);
    if (target.kind === 'USER') await this.users.adminGet(target.id);
    const before = await this.features.state();
    const after = applyChange(before, body);
    await this.features.save(after);
    await this.audit.record({
      actorUserId: auth.sub,
      shopId: target.kind === 'SHOP' ? target.id : null,
      action: 'SETTINGS_CHANGED',
      targetType: 'Setting',
      targetId: FEATURES_KEY,
      meta: {
        feature,
        target: target.kind,
        id: target.kind === 'GLOBAL' ? null : target.id,
        before: switchOf(before, body),
        after: enabled,
        request: auditRequest(requestMeta(req)),
      },
    });
    return this.view(auth);
  }

  private async mayEdit(auth: AccessClaims): Promise<boolean> {
    const user = await this.users.adminGet(auth.sub);
    return featureEditor(this.env, user.platformRole, user.phone);
  }
}

/** SUPER_ADMIN, and when FEATURE_ADMIN_PHONES_SHA256 is set, one of those phones (ADR 0074). */
export function featureEditor(
  env: Pick<Env, 'FEATURE_ADMIN_PHONES_SHA256'>,
  role: string | null,
  phone: string | null,
): boolean {
  if (role !== 'SUPER_ADMIN') return false;
  const allowed = env.FEATURE_ADMIN_PHONES_SHA256;
  if (allowed.length === 0) return true;
  if (phone === null) return false;
  return allowed.includes(createHash('sha256').update(phone).digest('hex'));
}

/** Throws VALIDATION_FAILED when the feature has no switch for this kind of target. */
export function assertFeatureTarget(body: FeatureChangeBody): void {
  const { target, feature } = body;
  if (target.kind !== 'GLOBAL' && !featureInfo(feature).targets.includes(target.kind)) {
    throw new DomainError('VALIDATION_FAILED', { fields: ['target'] });
  }
}

export function switchOf(state: FeatureState, body: FeatureChangeBody): boolean | null {
  const { target, feature } = body;
  if (target.kind === 'GLOBAL') return state.global[feature] ?? null;
  const bucket = target.kind === 'SHOP' ? state.shops : state.users;
  return bucket[target.id]?.[feature] ?? null;
}

/** A new state with one switch set or removed; empty buckets are dropped. */
export function applyChange(state: FeatureState, body: FeatureChangeBody): FeatureState {
  const { target, feature, enabled } = body;
  if (target.kind === 'GLOBAL') {
    return { ...state, global: { ...state.global, [feature]: enabled ?? undefined } };
  }
  const field = target.kind === 'SHOP' ? 'shops' : 'users';
  const merged: Record<string, boolean | null | undefined> = {
    ...state[field][target.id],
    [feature]: enabled,
  };
  const current = Object.fromEntries(
    Object.entries(merged).filter((e): e is [string, boolean] => typeof e[1] === 'boolean'),
  );
  const others = Object.entries(state[field]).filter(([id]) => id !== target.id);
  const bucket = Object.fromEntries(
    Object.keys(current).length > 0 ? [...others, [target.id, current]] : others,
  );
  return { ...state, [field]: bucket };
}
