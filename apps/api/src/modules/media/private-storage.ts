import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Env } from '../../config/env';

/** shop-private bucket (docs/04 §3): reached by browsers only through signed URLs. */
export interface PrivateStorage {
  /**
   * Signed PUT URL for exactly this Content-Type and Content-Length (Decision Q61); the headers
   * returned must be sent as they are.
   */
  presignPut(
    key: string,
    contentType: string,
    bytes: number,
    ttlSeconds: number,
  ): Promise<{ url: string; headers: Record<string, string> }>;
  presignGet(key: string, ttlSeconds: number): Promise<string>;
  /** Size of a stored object, or null when it does not exist. */
  size(key: string): Promise<number | null>;
  /** Bytes of a stored object, or null when it does not exist. */
  read(key: string): Promise<Buffer | null>;
  /** Writes an object (a published photoshoot image, a collection ZIP; M1.7 الف). */
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  /** Deletes every object under `prefix` (one media item). */
  deletePrefix(prefix: string): Promise<void>;
}

export const PRIVATE_STORAGE = Symbol('PRIVATE_STORAGE');

function isNotFound(err: unknown): boolean {
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
  return e.name === 'NotFound' || e.$metadata?.httpStatusCode === 404;
}

export class S3PrivateStorage implements PrivateStorage {
  private readonly s3: S3Client;
  /** Signs URLs for the host browsers use (S3_PUBLIC_ENDPOINT); signing is local, no request. */
  private readonly signer: S3Client;
  private readonly bucket: string;

  constructor(env: Env, bucket: string = env.S3_BUCKET_PRIVATE) {
    const base = {
      region: env.S3_REGION,
      forcePathStyle: true,
      credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
    };
    this.s3 = new S3Client({ ...base, endpoint: env.S3_ENDPOINT });
    this.signer = new S3Client({
      ...base,
      endpoint: env.S3_PUBLIC_ENDPOINT ?? env.S3_ENDPOINT,
      // No SDK checksum in the URL: the browser's body is not known when signing.
      requestChecksumCalculation: 'WHEN_REQUIRED',
    });
    this.bucket = bucket;
  }

  async presignPut(key: string, contentType: string, bytes: number, ttlSeconds: number) {
    const url = await getSignedUrl(
      this.signer,
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: contentType,
        ContentLength: bytes,
      }),
      {
        expiresIn: ttlSeconds,
        signableHeaders: new Set(['content-type', 'content-length']),
        unhoistableHeaders: new Set(['content-type', 'content-length']),
      },
    );
    return { url, headers: { 'content-type': contentType } };
  }

  presignGet(key: string, ttlSeconds: number): Promise<string> {
    return getSignedUrl(this.signer, new GetObjectCommand({ Bucket: this.bucket, Key: key }), {
      expiresIn: ttlSeconds,
    });
  }

  async size(key: string): Promise<number | null> {
    try {
      const head = await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return head.ContentLength ?? 0;
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
  }

  async read(key: string): Promise<Buffer | null> {
    try {
      const res = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return res.Body ? Buffer.from(await res.Body.transformToByteArray()) : null;
    } catch (err) {
      if (isNotFound(err) || (err as { name?: string }).name === 'NoSuchKey') return null;
      throw err;
    }
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.s3.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }),
    );
  }

  async deletePrefix(prefix: string): Promise<void> {
    const list = await this.s3.send(
      new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix }),
    );
    const keys = (list.Contents ?? []).flatMap((o) => (o.Key ? [{ Key: o.Key }] : []));
    if (keys.length === 0) return;
    await this.s3.send(
      new DeleteObjectsCommand({ Bucket: this.bucket, Delete: { Objects: keys, Quiet: true } }),
    );
  }
}

/** In-process storage for tests (STORAGE_DRIVER=memory); signed URLs point nowhere. */
export class MemoryPrivateStorage implements PrivateStorage {
  readonly objects = new Map<string, Buffer>();

  presignPut(key: string, contentType: string) {
    return Promise.resolve({
      url: `http://storage.invalid/shop-private/${key}`,
      headers: { 'content-type': contentType },
    });
  }

  presignGet(key: string): Promise<string> {
    return Promise.resolve(`http://storage.invalid/shop-private/${key}`);
  }

  size(key: string): Promise<number | null> {
    return Promise.resolve(this.objects.get(key)?.length ?? null);
  }

  read(key: string): Promise<Buffer | null> {
    return Promise.resolve(this.objects.get(key) ?? null);
  }

  put(key: string, body: Buffer): Promise<void> {
    this.objects.set(key, body);
    return Promise.resolve();
  }

  deletePrefix(prefix: string): Promise<void> {
    for (const key of this.objects.keys()) if (key.startsWith(prefix)) this.objects.delete(key);
    return Promise.resolve();
  }
}
