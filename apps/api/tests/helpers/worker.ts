import { execFile } from 'node:child_process';
import path from 'node:path';
import { S3_TEST_PASSWORD, S3_TEST_USER } from './s3';

const workerDir = path.resolve(__dirname, '../../../ai-worker');

/**
 * Runs the real Python ai-worker until the queue is empty (`--drain`), against the test
 * containers. Several can run at once to exercise FOR UPDATE SKIP LOCKED.
 */
export function drainWorker(databaseUrl: string, s3Endpoint: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'uv',
      ['run', '--frozen', 'python', '-m', 'ai_worker', '--drain'],
      {
        cwd: workerDir,
        env: {
          ...process.env,
          NODE_ENV: 'test',
          FAKE_PROVIDER: '1',
          DATABASE_URL: databaseUrl,
          S3_ENDPOINT: s3Endpoint,
          S3_ACCESS_KEY: S3_TEST_USER,
          S3_SECRET_KEY: S3_TEST_PASSWORD,
          S3_BUCKET_PRIVATE: 'shop-private',
          S3_BUCKET_PUBLIC: 'public-media',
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
