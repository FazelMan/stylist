import { EventEmitter } from 'node:events';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Client } from 'pg';
import { ENV, type Env } from '../../config/env';

const MAX_BACKOFF_MS = 30_000;

/**
 * Listens on `credits_changed` (trigger in migration credits_billing; payload = wallet id only,
 * Q121) with its own `pg` connection and fans the wallet id out to SSE subscribers. A lost
 * connection is re-established; a missed event is covered by the client's 30-second poll.
 */
@Injectable()
export class CreditsChangedListener implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('CreditsChangedListener');
  private readonly events = new EventEmitter().setMaxListeners(0);
  private conn: Client | null = null;
  private stopped = false;
  private backoffMs = 500;
  private timer: NodeJS.Timeout | null = null;

  constructor(@Inject(ENV) private readonly env: Env) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.env.JOBS_LISTENER) return;
    await this.connect();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    const conn = this.conn;
    this.conn = null;
    await conn?.end().catch(() => undefined);
  }

  /** Calls `fn` whenever wallet `accountId` changes. Returns the unsubscribe function. */
  subscribe(accountId: string, fn: () => void): () => void {
    this.events.on(accountId, fn);
    return () => this.events.off(accountId, fn);
  }

  /** Emits a change (the notification handler; also used by tests). */
  emit(accountId: string): void {
    this.events.emit(accountId);
  }

  private async connect(): Promise<void> {
    const conn = new Client({ connectionString: this.env.DATABASE_URL });
    const lost = () => {
      if (this.conn !== conn) return;
      this.conn = null;
      void conn.end().catch(() => undefined);
      this.reconnect();
    };
    conn.on('notification', (msg) => {
      if (msg.channel === 'credits_changed' && msg.payload) this.emit(msg.payload);
    });
    conn.on('error', (err) => {
      this.logger.warn({ err: err.message }, 'credits_changed connection error');
      lost();
    });
    conn.on('end', lost);
    try {
      await conn.connect();
      await conn.query('LISTEN credits_changed');
    } catch (err) {
      this.logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'credits_changed connect failed',
      );
      await conn.end().catch(() => undefined);
      this.reconnect();
      return;
    }
    if (this.stopped) {
      await conn.end().catch(() => undefined);
      return;
    }
    this.conn = conn;
    this.backoffMs = 500;
  }

  private reconnect(): void {
    if (this.stopped || this.timer) return;
    const delay = this.backoffMs;
    this.backoffMs = Math.min(this.backoffMs * 2, MAX_BACKOFF_MS);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.connect();
    }, delay);
  }
}
