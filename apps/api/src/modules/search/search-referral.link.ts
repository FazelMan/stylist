import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { ReferralsService } from '../billing';
import { SearchService } from './search.service';

/**
 * M2.9 (ADR 0028): the billing module asks the search module whether an order click came from a
 * real public search; search_logs stays inside this module (CLAUDE.md rule 2).
 */
@Injectable()
export class SearchReferralLink implements OnModuleInit {
  constructor(
    @Inject(ReferralsService) private readonly referrals: ReferralsService,
    @Inject(SearchService) private readonly search: SearchService,
  ) {}

  onModuleInit(): void {
    this.referrals.provideSearchRefCheck((id, hours) => this.search.validReferral(id, hours));
  }
}
