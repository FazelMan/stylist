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
import { JobsService } from './jobs.service';

/** Window re-read on the first connection, to cover jobs that finished while the API was down. */
const BOOT_CATCH_UP_MS = 24 * 60 * 60 * 1000;
/** Margin before the moment the connection was lost (clock skew, in-flight commits). */
const RECONNECT_MARGIN_MS = 60_000;
const MAX_BACKOFF_MS = 30_000;

/** Minimal surface of a LISTEN connection (pg.Client; a fake in unit tests). */
export interface ListenConnection {
  connect(): Promise<unknown>;
  query(sql: string): Promise<unknown>;
  end(): Promise<void>;
  on(event: 'notification', fn: (msg: { channel: string; payload?: string }) => void): unknown;
  on(event: 'error', fn: (err: Error) => void): unknown;
  on(event: 'end', fn: () => void): unknown;
}
export const LISTEN_CONNECTION_FACTORY = Symbol('LISTEN_CONNECTION_FACTORY');
export type ListenConnectionFactory = () => ListenConnection;

export function pgListenFactory(env: Env): ListenConnectionFactory {
  return () => new Client({ connectionString: env.DATABASE_URL });
}

/**
 * Listens on `jobs_done` (trigger in migration ai_jobs; payload = job id only) with its own `pg`
 * connection, since Prisma has no LISTEN. For each finished job it notifies SSE subscribers and
 * runs the JobsService handlers (the media module creates the generated Media rows; M1.6 adds the
 * credit charge and release). A lost connection is re-established and the jobs that finished in
 * the gap are re-read, so no notification is lost; handlers are idempotent.
 */
@Injectable()
export class JobsDoneListener implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('JobsDoneListener');
  private readonly events = new EventEmitter().setMaxListeners(0);
  private conn: ListenConnection | null = null;
  private stopped = false;
  private lastSeenAt: Date | null = null;
  private backoffMs = 500;
  private reconnectTimer: NodeJS.Timeout | null = null;
  /** Serialises handler runs, so one job is not processed twice at once. */
  private queue: Promise<void> = Promise.resolve();

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(LISTEN_CONNECTION_FACTORY) private readonly factory: ListenConnectionFactory,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.env.JOBS_LISTENER) return;
    await this.connect();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    const conn = this.conn;
    this.conn = null;
    await conn?.end().catch(() => undefined);
    await this.queue;
  }

  /** Subscribes to finished-job events of one job (SSE). Returns the unsubscribe function. */
  subscribe(jobId: string, fn: () => void): () => void {
    this.events.on(jobId, fn);
    return () => this.events.off(jobId, fn);
  }

  /** Processes one finished job (also used by tests and the catch-up scan). */
  handle(jobId: string): Promise<void> {
    const run = this.queue.then(async () => {
      try {
        const job = await this.jobs.finishedJob(jobId);
        if (!job) return;
        const errors = await this.jobs.dispatchFinished(job);
        for (const err of errors) {
          this.logger.error(
            { jobId, shopId: job.shopId, err: err instanceof Error ? err.message : String(err) },
            'jobs_done handler failed',
          );
        }
      } finally {
        // After the handlers, so the SSE status already lists the generated media.
        this.events.emit(jobId);
      }
    });
    this.queue = run.catch((err: unknown) => {
      this.logger.error(
        { jobId, err: err instanceof Error ? err.message : String(err) },
        'jobs_done failed',
      );
    });
    return this.queue;
  }

  /** Connected and listening (for tests and health). */
  get listening(): boolean {
    return this.conn !== null;
  }

  private async connect(): Promise<void> {
    const conn = this.factory();
    const since = this.lastSeenAt
      ? new Date(this.lastSeenAt.getTime() - RECONNECT_MARGIN_MS)
      : new Date(Date.now() - BOOT_CATCH_UP_MS);
    try {
      conn.on('notification', (msg) => {
        if (msg.channel === 'jobs_done' && msg.payload) void this.handle(msg.payload);
      });
      conn.on('error', (err) => {
        this.logger.warn({ err: err.message }, 'jobs_done connection error');
        this.lost(conn);
      });
      conn.on('end', () => {
        this.lost(conn);
      });
      await conn.connect();
      await conn.query('LISTEN jobs_done');
    } catch (err) {
      this.logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'jobs_done connect failed',
      );
      await conn.end().catch(() => undefined);
      this.scheduleReconnect();
      return;
    }
    if (this.stopped) {
      await conn.end().catch(() => undefined);
      return;
    }
    this.conn = conn;
    this.backoffMs = 500;
    // Notifications sent while we were not listening: re-read them (handlers are idempotent).
    const missed = await this.jobs.finishedSince(since).catch(() => []);
    this.lastSeenAt = new Date();
    for (const id of missed) void this.handle(id);
  }

  private lost(conn: ListenConnection): void {
    if (this.conn !== conn) return;
    this.conn = null;
    this.lastSeenAt = new Date();
    void conn.end().catch(() => undefined);
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    const delay = this.backoffMs;
    this.backoffMs = Math.min(this.backoffMs * 2, MAX_BACKOFF_MS);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, delay);
  }
}
