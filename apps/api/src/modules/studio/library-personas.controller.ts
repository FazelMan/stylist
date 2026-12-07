import { Controller, Get, Inject, Param, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { DomainError } from '../../common/domain-error';
import { PersonaService } from './persona.service';

/**
 * Photos of the platform's library personas (owner decision 2026-12-08). Platform assets made by
 * AI, not personal data: public and long-cached. The web app reaches them on its own origin
 * (`/v1/*` is proxied), so no external host is needed (rule 9).
 */
@Controller('v1/public/personas')
export class LibraryPersonasController {
  constructor(@Inject(PersonaService) private readonly personas: PersonaService) {}

  @Get(':file')
  async image(
    @Param('file') file: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const bytes = await this.personas.libraryImage(file);
    if (!bytes) throw new DomainError('NOT_FOUND');
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    return new StreamableFile(bytes, { type: 'image/webp', length: bytes.length });
  }
}
