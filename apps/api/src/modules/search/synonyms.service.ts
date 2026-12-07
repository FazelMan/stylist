import { Inject, Injectable } from '@nestjs/common';
import type { Synonyms } from '@stylist/contracts';
import { z } from 'zod';
import { SettingsService } from '../../infra/settings.service';
import { baseSynonyms, normalizeSynonymLine } from './analysis';

export const SYNONYMS_KEY = 'search.synonyms';
const stored = z.object({ extra: z.array(z.string()), updatedAt: z.string().nullable() });

/**
 * Clothing synonyms (M2.1 task 1): the versioned file in the repository plus the console's
 * additions (setting `search.synonyms`, SUPER_ADMIN, audited by the caller).
 */
@Injectable()
export class SynonymsService {
  private readonly base = baseSynonyms();

  constructor(@Inject(SettingsService) private readonly settings: SettingsService) {}

  async view(): Promise<Synonyms> {
    const s = stored.safeParse(await this.settings.raw(SYNONYMS_KEY));
    return {
      base: this.base,
      extra: s.success ? s.data.extra : [],
      updatedAt: s.success ? s.data.updatedAt : null,
    };
  }

  /** Rules the index uses: base file, then console lines, all normalized. */
  async effective(): Promise<string[]> {
    const v = await this.view();
    return [...this.base, ...v.extra.map(normalizeSynonymLine)];
  }

  async save(extra: string[]): Promise<Synonyms> {
    await this.settings.set(SYNONYMS_KEY, { extra, updatedAt: new Date().toISOString() });
    return this.view();
  }
}
