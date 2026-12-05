import { Module } from '@nestjs/common';
import { CreditsService } from './credits.service';

/** Credits (CLAUDE.md rules 2 and 5): only CreditsService changes balances. */
@Module({ providers: [CreditsService], exports: [CreditsService] })
export class CreditsModule {}
