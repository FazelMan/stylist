import { createApp } from './app.factory';
import { loadEnv } from './config/env';
import { setupTracing } from './infra/tracing';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const tracing = setupTracing(env);
  const app = await createApp(env);
  if (tracing) process.once('beforeExit', () => void tracing.shutdown());
  await app.listen(env.API_PORT);
}

bootstrap().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
