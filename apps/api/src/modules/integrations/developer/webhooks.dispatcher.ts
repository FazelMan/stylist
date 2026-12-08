import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { integrationsEnabled } from '../../../common/integrations-flag.guard';
import { ENV, type Env } from '../../../config/env';
import { REDIS, type RedisLike } from '../../../infra/redis.service';
import { WebhooksService } from './webhooks.service';

/** Every few seconds: outbox → deliveries → due sends (one API instance per tick, Redis NX). */
@Injectable()
export class WebhooksDispatcher implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('WebhooksDispatcher');
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(WebhooksService) private readonly hooks: WebhooksService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.env.WEBHOOK_DISPATCHER || !integrationsEnabled(this.env)) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.env.WEBHOOK_DISPATCH_MS);
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    if (this.running) return;
    const seconds = Math.max(1, Math.ceil(this.env.WEBHOOK_DISPATCH_MS / 1000));
    if ((await this.redis.set('webhook:tick', '1', 'EX', seconds, 'NX')) === null) return;
    this.running = true;
    try {
      await this.hooks.dispatch();
    } catch (err) {
      this.logger.error({ code: err instanceof Error ? err.name : 'ERROR' }, 'webhook tick failed');
    } finally {
      this.running = false;
    }
  }
}
