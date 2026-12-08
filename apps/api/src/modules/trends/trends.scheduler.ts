import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ENV, type Env } from '../../config/env';
import { PrismaService } from '../../infra/prisma.service';
import { TrendsService } from './trends.service';

/** Advisory lock: one aggregation across API instances (same scheme as the ops scheduler). */
const TRENDS_LOCK = 61_301;

/** M3.6: re-aggregates yesterday and today (late events) every TRENDS_INTERVAL_MS. */
@Injectable()
export class TrendsScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('TrendsScheduler');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(TrendsService) private readonly trends: TrendsService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.env.OPS_SCHEDULER) return;
    this.timer = setInterval(() => {
      void this.run();
    }, this.env.TRENDS_INTERVAL_MS);
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async run(): Promise<void> {
    const db = this.prisma.unscoped('trends scheduler advisory lock');
    try {
      await db.$transaction(
        async (tx) => {
          const rows = await tx.$queryRaw<
            { ok: boolean }[]
          >`SELECT pg_try_advisory_xact_lock(${TRENDS_LOCK}) AS ok`;
          if (!rows[0]?.ok) return;
          for (const day of TrendsService.recentDays()) await this.trends.aggregate(day);
        },
        { timeout: 10 * 60_000 },
      );
    } catch (err) {
      this.logger.error({ err: err instanceof Error ? err.message : String(err) }, 'trends failed');
    }
  }
}
