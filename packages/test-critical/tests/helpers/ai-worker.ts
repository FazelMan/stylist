import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { S3_PASSWORD, S3_USER } from '../../global-setup.js';

const workerDir = path.resolve(import.meta.dirname, '../../../../apps/ai-worker');
const python = path.join(workerDir, '.venv/bin/python');
// The QC models of ADR 0043 are not in git: CI has none, a developer machine may have fetched them
// (scripts/fetch_models.py). Without a pinned folder the same test would run face_preservation on
// the fake output on one machine only. These tests are about routing, credits and data rules, not
// QC scores (those are covered in apps/ai-worker): always the CI state, unless a test asks.
const noModels = mkdtempSync(path.join(tmpdir(), 'ai-worker-no-models-'));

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
          LOCAL_MODELS_DIR: noModels,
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
