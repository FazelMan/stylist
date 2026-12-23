import { createHmac, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable } from '@nestjs/common';
import {
  VOICE_MAX_BYTES,
  VOICE_SAMPLE_RATE,
  type VoiceFeedbackBody,
  type VoicePartial,
  type VoiceSearch,
  voiceSearchSchema,
} from '@stylist/contracts';
import type { ErrorCode } from '@stylist/i18n';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { FeaturesService } from '../../infra/features.service';
import { PrismaService } from '../../infra/prisma.service';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { SettingsService } from '../../infra/settings.service';
import { FeedbackService } from '../feedback';

/** Settings key the running worker writes: its recognizer, or null (voice search off). */
export const VOICE_MODEL_KEY = 'voice.model';
// [پیکربندی] Searches per IP and hour; mobile carriers put many shoppers behind one address.
const PER_IP_HOUR = 120;
// [پیکربندی] Texts asked for while speaking: a sentence of a few seconds takes five to ten.
const PARTIAL_PER_IP_HOUR = 1_800;
// [پیکربندی] The worker answers in well under a second; the shopper waits at most this long.
const ANSWER_MS = 10_000;
// [پیکربندی] A text "so far" later than this is of no use; the worker then skips the recording.
const PARTIAL_ANSWER_MS = 3_000;
const POLL_MS = 80;
/** A row nobody came back for: the worker's sweep deletes it after this. */
const ROW_TTL_MS = 60_000;
const MIN_SECONDS = 0.3;

/** Worker error codes shown to the shopper. */
const WORKER_ERRORS: Record<string, ErrorCode> = {
  VOICE_AUDIO_INVALID: 'VOICE_AUDIO_INVALID',
  VOICE_NO_SPEECH: 'VOICE_NO_SPEECH',
};

/** The one format the browser sends: a plain 44-byte header, 16 kHz, mono, 16-bit PCM. */
export function isVoiceWav(b: unknown): b is Buffer {
  return (
    Buffer.isBuffer(b) &&
    b.length >= 44 + MIN_SECONDS * VOICE_SAMPLE_RATE * 2 &&
    b.length <= VOICE_MAX_BYTES &&
    b.toString('latin1', 0, 4) === 'RIFF' &&
    b.toString('latin1', 8, 16) === 'WAVEfmt ' &&
    b.readUInt16LE(20) === 1 &&
    b.readUInt16LE(22) === 1 &&
    b.readUInt32LE(24) === VOICE_SAMPLE_RATE &&
    b.readUInt16LE(34) === 16 &&
    b.toString('latin1', 36, 40) === 'data'
  );
}

/**
 * Search by voice (ADR 0086): the recording waits in an unlogged table for the worker's local
 * model, the answer goes back in the same request and the row is deleted, whatever the outcome.
 * No recording and no text is logged or kept.
 */
@Injectable()
export class VoiceSearchService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(FeaturesService) private readonly features: FeaturesService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(FeedbackService) private readonly feedback: FeedbackService,
  ) {}

  private get db() {
    return this.prisma.unscoped('voice search: platform table without shop or person (ADR 0086)');
  }

  /** The switch, public search (where the text goes) and a worker with a recognizer. */
  async available(): Promise<boolean> {
    if (!(await this.features.enabled('voiceSearch'))) return false;
    if (!(await this.features.enabled('publicSearch')) || !this.env.OPENSEARCH_URL) return false;
    return (await this.model()) !== null;
  }

  private async model(): Promise<string | null> {
    const raw = await this.settings.raw(VOICE_MODEL_KEY);
    return typeof raw === 'string' && raw.length > 0 ? raw : null;
  }

  private hmac(value: string): string {
    return createHmac('sha256', this.env.OTP_HMAC_SECRET).update(value).digest('hex');
  }

  private async rateLimit(
    kind: 'search' | 'partial' | 'feedback',
    ip: string,
    perHour = PER_IP_HOUR,
  ): Promise<void> {
    const key = `voice:${kind}:${this.hmac(`voice:${ip}`)}`;
    const n = await this.redis.incr(key);
    await this.redis.expire(key, 3600, 'NX');
    if (n > perHour) throw new DomainError('VOICE_RATE_LIMITED');
  }

  /** `idempotencyKey`: a repeat sent while the first is still running waits for the same answer. */
  async search(body: unknown, ip: string, idempotencyKey?: string): Promise<VoiceSearch> {
    const wav = await this.accept(body);
    await this.rateLimit('search', ip);
    const id = idempotencyKey ? this.hmac(`voice:${ip}:${idempotencyKey}`) : randomUUID();
    return this.transcribe(id, wav, ANSWER_MS);
  }

  /**
   * The same for a recording still going on: what it says so far. Nothing heard yet is an answer,
   * not an error, and the limit is its own, so speaking never uses up the searches themselves.
   */
  async partial(body: unknown, ip: string): Promise<VoicePartial> {
    const wav = await this.accept(body);
    await this.rateLimit('partial', ip, PARTIAL_PER_IP_HOUR);
    try {
      return await this.transcribe(randomUUID(), wav, PARTIAL_ANSWER_MS);
    } catch (err) {
      if (err instanceof DomainError && err.code === 'VOICE_NO_SPEECH') {
        return { text: '', language: null };
      }
      throw err;
    }
  }

  private async accept(body: unknown): Promise<Buffer> {
    await this.features.assertEnabled('voiceSearch');
    if (!(await this.available())) throw new DomainError('VOICE_SEARCH_UNAVAILABLE');
    if (!isVoiceWav(body)) throw new DomainError('VOICE_AUDIO_INVALID');
    return body;
  }

  private async transcribe(id: string, wav: Buffer, answerMs: number): Promise<VoiceSearch> {
    await this.db.voiceSearch.createMany({
      data: [{ id, audio: new Uint8Array(wav), expiresAt: new Date(Date.now() + ROW_TTL_MS) }],
      skipDuplicates: true,
    });
    try {
      await this.db.$executeRaw`SELECT pg_notify('voice_search', '')`;
      return await this.answer(id, answerMs);
    } finally {
      await this.db.voiceSearch.deleteMany({ where: { id } });
    }
  }

  private async answer(id: string, answerMs: number): Promise<VoiceSearch> {
    const deadline = Date.now() + answerMs;
    while (Date.now() < deadline) {
      const row = await this.db.voiceSearch.findUnique({
        where: { id },
        select: { status: true, text: true, language: true, errorCode: true },
      });
      // Gone: a repeat of the same request took the answer.
      if (!row) throw new DomainError('VOICE_SEARCH_FAILED');
      if (row.status === 'DONE') return voiceSearchSchema.parse(row);
      if (row.status === 'FAILED') {
        throw new DomainError(WORKER_ERRORS[row.errorCode ?? ''] ?? 'VOICE_SEARCH_FAILED');
      }
      await sleep(POLL_MS);
    }
    throw new DomainError('VOICE_SEARCH_UNAVAILABLE');
  }

  /** Was it heard right, with coded reasons (rule 11). Codes only, never the text heard. */
  async recordFeedback(body: VoiceFeedbackBody, ip: string): Promise<void> {
    await this.rateLimit('feedback', ip);
    const model = await this.model();
    await this.feedback.record({
      actor: 'SHOPPER',
      target: 'VOICE_SEARCH',
      reasons: body.reasons,
      comment: body.comment ?? null,
      meta: { language: body.language, helpful: body.helpful, ...(model ? { model } : {}) },
    });
  }
}
