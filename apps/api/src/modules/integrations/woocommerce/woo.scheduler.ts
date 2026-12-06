import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ENV, type Env } from '../../../config/env';
import { REDIS, type RedisLike } from '../../../infra/redis.service';
import { WooConnectionService } from './woo-connection.service';
import { WooSyncService, errorCode } from './woo-sync.service';

/** Daily full sync and the health check of every live connection (docs/04, M1.10). */
@Injectable()
export class WooScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('WooScheduler');
  private readonly timers: NodeJS.Timeout[] = [];

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(WooConnectionService) private readonly connections: WooConnectionService,
    @Inject(WooSyncService) private readonly sync: WooSyncService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.env.WOO_SCHEDULER) return;
    this.timers.push(
      setInterval(() => {
        void this.once('woo:tick:sync', this.env.WOO_SYNC_INTERVAL_MS, () => this.sync.syncAll());
      }, this.env.WOO_SYNC_INTERVAL_MS),
      setInterval(() => {
        void this.once('woo:tick:health', this.env.WOO_HEALTH_INTERVAL_MS, () => this.health());
      }, this.env.WOO_HEALTH_INTERVAL_MS),
    );
  }

  onApplicationShutdown(): void {
    for (const t of this.timers) clearInterval(t);
  }

  async health(): Promise<void> {
    for (const shopId of await this.connections.liveShopIds()) {
      try {
        await this.connections.checkHealth(shopId);
      } catch (err) {
        this.logger.warn({ shopId, code: errorCode(err) }, 'woo health check not run');
      }
    }
  }

  /** One API instance per tick (Redis NX for a little less than the interval). */
  private async once(key: string, intervalMs: number, fn: () => Promise<void>): Promise<void> {
    const seconds = Math.max(1, Math.floor((intervalMs * 0.9) / 1000));
    if ((await this.redis.set(key, '1', 'EX', seconds, 'NX')) === null) return;
    try {
      await fn();
    } catch (err) {
      this.logger.error({ code: errorCode(err) }, 'woo scheduled task failed');
    }
  }
}
