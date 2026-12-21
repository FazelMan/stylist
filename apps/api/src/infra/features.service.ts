import { Inject, Injectable } from '@nestjs/common';
import {
  type FeatureKey,
  type FeatureState,
  type Features,
  featureStateSchema,
  featuresSchema,
  resolveFeature,
} from '@stylist/contracts';
import { DomainError } from '../common/domain-error';
import { SettingsService } from './settings.service';
import type { TenantTx } from './prisma.service';

/**
 * ADR 0074: global, per-shop and per-user switches in one setting. The old `features` setting
 * (M1.11) was a set of global flags all saved as on, including features that are not ready; it is
 * no longer read, so every feature starts from the registry default (only READY ones on).
 */
export const FEATURES_KEY = 'features.v2';

const EMPTY: FeatureState = { global: {}, shops: {}, users: {} };
const LEGACY = ['tryon', 'photoshoot', 'woo', 'storefrontReports', 'publicSearch'] as const;

/** Defaults of the old global flags, kept for the M1.11 settings view and the CLI. */
export function defaultFeatures(): Features {
  return legacyView(EMPTY);
}

function legacyView(state: FeatureState): Features {
  return featuresSchema.parse(
    Object.fromEntries(LEGACY.map((key) => [key, resolveFeature(state, key)])),
  );
}

@Injectable()
export class FeaturesService {
  constructor(@Inject(SettingsService) private readonly settings: SettingsService) {}

  state(tx?: TenantTx): Promise<FeatureState> {
    return this.settings.get(FEATURES_KEY, featureStateSchema, EMPTY, tx);
  }

  /** The old global flags (settings view, public search). */
  async get(): Promise<Features> {
    return legacyView(await this.state());
  }

  async enabled(
    key: FeatureKey,
    scope: { shopId?: string | null; userId?: string | null } = {},
    tx?: TenantTx,
  ): Promise<boolean> {
    return resolveFeature(await this.state(tx), key, scope);
  }

  /** Refuses a switched-off feature before any job or credit (FEATURE_DISABLED, 403). */
  async assertEnabled(
    key: FeatureKey,
    scope: { shopId?: string | null; userId?: string | null } = {},
    tx?: TenantTx,
  ): Promise<void> {
    if (!(await this.enabled(key, scope, tx))) {
      throw new DomainError('FEATURE_DISABLED', { feature: key });
    }
  }

  /** Stores a new state (the caller checked the role and audits). */
  async save(state: FeatureState): Promise<void> {
    await this.settings.set(FEATURES_KEY, featureStateSchema.parse(state));
  }

  /** The old global setter (M1.11 settings page, CLI): writes the same global switches. */
  async setLegacy(after: Features): Promise<Features> {
    const state = await this.state();
    const global = { ...state.global };
    for (const key of LEGACY) global[key] = after[key];
    await this.save({ ...state, global });
    return legacyView({ ...state, global });
  }
}
