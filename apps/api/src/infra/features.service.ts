import { Inject, Injectable } from '@nestjs/common';
import { type Features, featuresSchema } from '@stylist/contracts';
import { z } from 'zod';

import { SettingsService } from './settings.service';

export const FEATURES_KEY = 'features';

/**
 * Feature flags (`features` setting, edited in the console). Before the first console edit:
 * public search is enabled on all deployments. Explicit console overrides still take priority.
 */
export function defaultFeatures(): Features {
  return {
    tryon: true,
    photoshoot: true,
    woo: true,
    storefrontReports: true,
    publicSearch: true,
  };
}

@Injectable()
export class FeaturesService {
  constructor(@Inject(SettingsService) private readonly settings: SettingsService) {}

  /** Stored flags over the defaults: a flag added after the last console save keeps its default. */
  async get(): Promise<Features> {
    const defaults = defaultFeatures();
    const stored = await this.settings.get(FEATURES_KEY, z.record(z.string(), z.boolean()), {});
    const merged = featuresSchema.safeParse({
      ...defaults,
      ...Object.fromEntries(Object.entries(stored).filter(([k]) => k in defaults)),
    });
    return merged.success ? merged.data : defaults;
  }
}
