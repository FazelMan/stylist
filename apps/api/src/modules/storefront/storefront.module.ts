import { Module } from '@nestjs/common';
import { OrderIntentsService } from './order-intents.service';

/** Storefront (CLAUDE.md rule 2); the public pages arrive in M1.4. */
@Module({ providers: [OrderIntentsService], exports: [OrderIntentsService] })
export class StorefrontModule {}
