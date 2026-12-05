import { Inject, Injectable } from '@nestjs/common';
import {
  DEFAULT_HEALTH_WEIGHTS,
  DEFAULT_MEASUREMENT_RANGES,
  HEALTH_ITEMS,
  type HealthWeights,
  type MeasurementRanges,
} from '@stylist/contracts';
import { z } from 'zod';
import { SettingsService } from '../../infra/settings.service';

const rangesSchema = z.record(
  z.string(),
  z.object({ min: z.number().nonnegative(), max: z.number().positive() }),
);
const weightsSchema = z.object(
  Object.fromEntries(HEALTH_ITEMS.map((k) => [k, z.number().nonnegative()])) as Record<
    (typeof HEALTH_ITEMS)[number],
    z.ZodNumber
  >,
);

/** [پیکربندی] values of the catalog (Decisions Q64, Q66). */
@Injectable()
export class CatalogSettingsService {
  constructor(@Inject(SettingsService) private readonly settings: SettingsService) {}

  measurementRanges(): Promise<MeasurementRanges> {
    return this.settings.get('catalog.measurementRanges', rangesSchema, DEFAULT_MEASUREMENT_RANGES);
  }

  healthWeights(): Promise<HealthWeights> {
    return this.settings.get('catalog.healthWeights', weightsSchema, DEFAULT_HEALTH_WEIGHTS);
  }
}
