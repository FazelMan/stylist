import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { Env } from '../../config/env';

/** Public-media object storage (docs/04 §2: bucket public-media). */
export interface PublicStorage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** Deletes every object under `prefix` (one published media item). */
  deletePrefix(prefix: string): Promise<void>;
}

export const PUBLIC_STORAGE = Symbol('PUBLIC_STORAGE');

/** S3-compatible storage (MinIO in development). */
export class S3PublicStorage implements PublicStorage {
  private readonly s3: S3Client;

  constructor(private readonly env: Env) {
    this.s3 = new S3Client({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      forcePathStyle: true,
      credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
    });
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.env.S3_BUCKET_PUBLIC,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
  }

  async delete(key: string): Promise<void> {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.env.S3_BUCKET_PUBLIC, Key: key }));
  }

  async deletePrefix(prefix: string): Promise<void> {
    const Bucket = this.env.S3_BUCKET_PUBLIC;
    const list = await this.s3.send(new ListObjectsV2Command({ Bucket, Prefix: prefix }));
    const keys = (list.Contents ?? []).flatMap((o) => (o.Key ? [{ Key: o.Key }] : []));
    if (keys.length === 0) return;
    await this.s3.send(
      new DeleteObjectsCommand({ Bucket, Delete: { Objects: keys, Quiet: true } }),
    );
  }
}

/** In-process storage for tests (STORAGE_DRIVER=memory; refused in production by env.ts). */
export class MemoryPublicStorage implements PublicStorage {
  readonly objects = new Map<string, { body: Buffer; contentType: string }>();

  put(key: string, body: Buffer, contentType: string): Promise<void> {
    this.objects.set(key, { body, contentType });
    return Promise.resolve();
  }

  delete(key: string): Promise<void> {
    this.objects.delete(key);
    return Promise.resolve();
  }

  deletePrefix(prefix: string): Promise<void> {
    for (const key of this.objects.keys()) if (key.startsWith(prefix)) this.objects.delete(key);
    return Promise.resolve();
  }
}
