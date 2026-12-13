import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ENV, type Env } from '../../config/env';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { RadarService } from './radar.service';

/**
 * ADR 0047: every RADAR_TICK_MS, one API instance (Redis NX) starts the shops whose data is older
 * than the TTL and deletes expired items. Off with RADAR_SCHEDULER=false.
 */
@Injectable()
export class RadarScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('RadarScheduler');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(RadarService) private readonly radar: RadarService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.env.RADAR_SCHEDULER) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.env.RADAR_TICK_MS);
    // First look shortly after start, not a whole tick later.
    setTimeout(() => {
      void this.tick();
    }, 30_000).unref();
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.radar.shutdown();
  }

  async tick(): Promise<void> {
    const seconds = Math.max(1, Math.floor((this.env.RADAR_TICK_MS * 0.9) / 1000));
    if ((await this.redis.set('radar:tick', '1', 'EX', seconds, 'NX')) === null) return;
    try {
      await this.radar.runDue();
    } catch (err) {
      this.logger.error({ err: String(err) }, 'radar tick failed');
    }
  }
}
