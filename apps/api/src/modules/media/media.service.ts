import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { PUBLIC_STORAGE, type PublicStorage } from './storage';

export type ImageType = 'image/png' | 'image/jpeg' | 'image/webp';

const EXTENSION: Record<ImageType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

/** Detects PNG, JPEG or WebP from the file's magic bytes (the declared type is not trusted). */
export function sniffImageType(bytes: Buffer): ImageType | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.subarray(0, 4).toString('latin1') === 'RIFF' &&
    bytes.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

/** Media (CLAUDE.md rule 2). M1.2 needs only public logo storage (Decision Q51). */
@Injectable()
export class MediaService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PUBLIC_STORAGE) private readonly storage: PublicStorage,
  ) {}

  /** Validates and stores a shop logo; returns its storage key in public-media. */
  async putShopLogo(shopId: string, bytes: Buffer): Promise<string> {
    if (bytes.length > this.env.LOGO_MAX_BYTES) throw new DomainError('LOGO_TOO_LARGE');
    const type = sniffImageType(bytes);
    if (!type) throw new DomainError('LOGO_INVALID');
    const hash = createHash('sha256').update(bytes).digest('hex');
    const key = `shops/${shopId}/logo/${hash}.${EXTENSION[type]}`;
    await this.storage.put(key, bytes, type);
    return key;
  }

  async deletePublic(key: string): Promise<void> {
    await this.storage.delete(key);
  }

  /** Browser URL of a public-media object (our own host; docs/04 §2). */
  publicUrl(key: string | null): string | null {
    return key ? `${this.env.PUBLIC_MEDIA_BASE_URL.replace(/\/$/, '')}/${key}` : null;
  }
}
