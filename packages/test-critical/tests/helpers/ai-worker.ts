import { execFile, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { S3_PASSWORD, S3_USER } from '../../global-setup.js';

const workerDir = path.resolve(import.meta.dirname, '../../../../apps/ai-worker');
const python = path.join(workerDir, '.venv/bin/python');

/** Runs the real ai-worker (FAKE_PROVIDER=1) until the queue is empty. */
export function drainWorker(
  databaseUrl: string,
  s3Endpoint: string,
  extra: Record<string, string> = {},
): Promise<string> {
  if (!existsSync(python)) {
    execFileSync('uv', ['sync', '--frozen'], { cwd: workerDir, stdio: 'pipe' });
  }
  return new Promise((resolve, reject) => {
    execFile(
      python,
      ['-m', 'ai_worker', '--drain'],
      {
        cwd: workerDir,
        env: {
          ...process.env,
          NODE_ENV: 'test',
          FAKE_PROVIDER: '1',
          EMBEDDING_BACKEND: 'fake',
          DATABASE_URL: databaseUrl,
          S3_ENDPOINT: s3Endpoint,
          S3_ACCESS_KEY: S3_USER,
          S3_SECRET_KEY: S3_PASSWORD,
          S3_BUCKET_PRIVATE: 'shop-private',
          S3_BUCKET_PUBLIC: 'public-media',
          S3_BUCKET_SHOPPER: 'shopper-private',
          ...extra,
        },
        timeout: 120_000,
      },
      (err, stdout, stderr) => {
        if (err) reject(new Error(`ai-worker failed: ${stderr || err.message}`));
        else resolve(stdout);
      },
    );
  });
}
