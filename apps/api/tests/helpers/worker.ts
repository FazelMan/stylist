import { type ChildProcess, execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { S3_TEST_PASSWORD, S3_TEST_USER } from './s3';

const workerDir = path.resolve(__dirname, '../../../ai-worker');
const python = path.join(workerDir, '.venv/bin/python');

function workerEnv(
  databaseUrl: string,
  s3Endpoint: string,
  extra: Record<string, string>,
): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NODE_ENV: 'test',
    FAKE_PROVIDER: '1',
    EMBEDDING_BACKEND: 'fake',
    DATABASE_URL: databaseUrl,
    S3_ENDPOINT: s3Endpoint,
    S3_ACCESS_KEY: S3_TEST_USER,
    S3_SECRET_KEY: S3_TEST_PASSWORD,
    S3_BUCKET_PRIVATE: 'shop-private',
    S3_BUCKET_PUBLIC: 'public-media',
    S3_BUCKET_SHOPPER: 'shopper-private',
    WORKER_POLL_INTERVAL: '0.2',
    // As in CI and in test-critical: the QC models a developer fetched for the local bed
    // (apps/ai-worker/models) must not judge the fake provider's images. A test that wants
    // them passes LOCAL_MODELS_DIR in `extra`.
    LOCAL_MODELS_DIR: path.join(workerDir, '.no-models-in-tests'),
    ...extra,
  };
}

/** The worker's own virtualenv, created from uv.lock if it is not there yet. */
function ensurePython(): string {
  if (!existsSync(python)) {
    execFileSync('uv', ['sync', '--frozen'], { cwd: workerDir, stdio: 'pipe' });
  }
  return python;
}

/**
 * Runs the real Python ai-worker until the queue is empty (`--drain`), against the test
 * containers. Several can run at once to exercise FOR UPDATE SKIP LOCKED.
 */
export function drainWorker(
  databaseUrl: string,
  s3Endpoint: string,
  extra: Record<string, string> = {},
): Promise<string> {
  const bin = ensurePython();
  return new Promise((resolve, reject) => {
    execFile(
      bin,
      ['-m', 'ai_worker', '--drain'],
      { cwd: workerDir, env: workerEnv(databaseUrl, s3Endpoint, extra), timeout: 170_000 },
      (err, stdout, stderr) => {
        if (err) reject(new Error(`ai-worker failed: ${stderr || err.message}`));
        else resolve(stdout);
      },
    );
  });
}

export interface RunningWorker {
  proc: ChildProcess;
  /** Resolves with the exit code (or the signal name). */
  exited: Promise<number | string>;
  output(): string;
}

/**
 * Starts a long-running worker (no --drain) for kill, shutdown and heartbeat tests. The Python
 * process is started directly (not through `uv run`), so a signal reaches the worker itself.
 */
export async function startWorker(
  databaseUrl: string,
  s3Endpoint: string,
  extra: Record<string, string> = {},
): Promise<RunningWorker> {
  const proc = spawn(ensurePython(), ['-m', 'ai_worker'], {
    cwd: workerDir,
    env: workerEnv(databaseUrl, s3Endpoint, extra),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  proc.stdout.on('data', (d: Buffer) => (out += d.toString()));
  proc.stderr.on('data', (d: Buffer) => (out += d.toString()));
  const exited = new Promise<number | string>((resolve) => {
    proc.on('exit', (code, signal) => {
      resolve(code ?? signal ?? 'unknown');
    });
  });
  const ready = Date.now() + 60_000;
  while (!out.includes('ai-worker ready')) {
    if (proc.exitCode !== null || Date.now() > ready) {
      throw new Error(`ai-worker did not start: ${out}`);
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  return { proc, exited, output: () => out };
}
