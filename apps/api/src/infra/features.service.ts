import { Inject, Injectable } from '@nestjs/common';
import { type Features, featuresSchema } from '@stylist/contracts';
import { z } from 'zod';
import { ENV, type Env } from '../config/env';
import { SettingsService } from './settings.service';

export const FEATURES_KEY = 'features';

/**
 * Feature flags (`features` setting, edited in the console). Before the first console edit:
 * phase 1 features on; public search (M2.1) on everywhere except production, where it waits for
 * the phase 1 gate (ADR 0019).
 */
export function defaultFeatures(nodeEnv: Env['NODE_ENV']): Features {
  return {
    tryon: true,
    photoshoot: true,
    woo: true,
    storefrontReports: true,
    publicSearch: nodeEnv !== 'production',
  };
}

@Injectable()
export class FeaturesService {
  constructor(
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Stored flags over the defaults: a flag added after the last console save keeps its default. */
  async get(): Promise<Features> {
    const defaults = defaultFeatures(this.env.NODE_ENV);
    const stored = await this.settings.get(FEATURES_KEY, z.record(z.string(), z.boolean()), {});
    const merged = featuresSchema.safeParse({
      ...defaults,
      ...Object.fromEntries(Object.entries(stored).filter(([k]) => k in defaults)),
    });
    return merged.success ? merged.data : defaults;
  }
}
