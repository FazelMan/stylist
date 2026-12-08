import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog';
import { CreditsModule } from '../credits';
import { FeedbackModule } from '../feedback';
import { JobsModule } from '../jobs';
import { MediaModule } from '../media';
import { ShopsModule } from '../shops';
import { BrandKitService } from './brand-kit.service';
import { GarmentSpecService } from './garment-spec.service';
import { IdentityPackService } from './identity-pack.service';
import { LibraryPersonasController } from './library-personas.controller';
import { PhotoshootController } from './photoshoot.controller';
import { PhotoshootService } from './photoshoot.service';
import { PersonaService } from './persona.service';
import { PreflightService } from './preflight.service';
import { StudioController } from './studio.controller';
import { StudioBatchService } from './studio-batch.service';
import { StudioToolsService } from './studio-tools.service';

/**
 * Studio (CLAUDE.md rule 2): the virtual photoshoot (M1.7 الف, docs/08) and the simple tools
 * with the persona library (M1.7 ب). Owns garment photos,
 * photoshoot specs, identity packs, brand kits and batches; everything else through the public
 * services of catalog, media, jobs, credits and feedback.
 */
@Module({
  imports: [CatalogModule, CreditsModule, FeedbackModule, JobsModule, MediaModule, ShopsModule],
  controllers: [PhotoshootController, StudioController, LibraryPersonasController],
  providers: [
    GarmentSpecService,
    BrandKitService,
    IdentityPackService,
    PreflightService,
    PhotoshootService,
    PersonaService,
    StudioToolsService,
    StudioBatchService,
  ],
  exports: [
    GarmentSpecService,
    IdentityPackService,
    PhotoshootService,
    PersonaService,
    StudioToolsService,
  ],
})
export class StudioModule {}
