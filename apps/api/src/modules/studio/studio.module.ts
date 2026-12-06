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
import { PhotoshootController } from './photoshoot.controller';
import { PhotoshootService } from './photoshoot.service';
import { PreflightService } from './preflight.service';

/**
 * Studio (CLAUDE.md rule 2): the virtual photoshoot (M1.7 الف, docs/08). Owns garment photos,
 * photoshoot specs, identity packs, brand kits and batches; everything else through the public
 * services of catalog, media, jobs, credits and feedback.
 */
@Module({
  imports: [CatalogModule, CreditsModule, FeedbackModule, JobsModule, MediaModule, ShopsModule],
  controllers: [PhotoshootController],
  providers: [
    GarmentSpecService,
    BrandKitService,
    IdentityPackService,
    PreflightService,
    PhotoshootService,
  ],
  exports: [GarmentSpecService, IdentityPackService, PhotoshootService],
})
export class StudioModule {}
