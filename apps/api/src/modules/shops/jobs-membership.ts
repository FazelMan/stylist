import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { JobsService } from '../jobs';
import { MembersService } from './members.service';

/**
 * Tells the jobs routes (/v1/jobs/:id, not under /v1/shops/:shopId) who belongs to a shop. The
 * jobs module cannot import shops (shops → media → jobs), so the membership check is a hook.
 */
@Injectable()
export class JobsMembership implements OnModuleInit {
  constructor(
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(MembersService) private readonly members: MembersService,
  ) {}

  onModuleInit(): void {
    this.jobs.provideMembership((userId) => this.members.rolesOf(userId));
  }
}
