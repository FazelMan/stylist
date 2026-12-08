import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ENV, type Env } from '../../../config/env';
import { integrationsEnabled } from '../../../common/integrations-flag.guard';
import { REDIS, type RedisLike } from '../../../infra/redis.service';
import { FeedsService, feedErrorCode } from './feeds.service';

/** Every minute: start the feeds whose time has come (one API instance per tick, Redis NX). */
@Injectable()
export class FeedsScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('FeedsScheduler');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(FeedsService) private readonly feeds: FeedsService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.env.FEED_SCHEDULER || !integrationsEnabled(this.env)) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.env.FEED_TICK_MS);
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    const seconds = Math.max(1, Math.floor((this.env.FEED_TICK_MS * 0.9) / 1000));
    if ((await this.redis.set('feed:tick', '1', 'EX', seconds, 'NX')) === null) return;
    try {
      await this.feeds.runDue();
    } catch (err) {
      this.logger.error({ code: feedErrorCode(err) }, 'feed tick failed');
    }
  }
}
