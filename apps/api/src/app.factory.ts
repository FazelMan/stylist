import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { SIZE_CHART_MAX_BYTES, VOICE_CONTENT_TYPE, VOICE_MAX_BYTES } from '@stylist/contracts';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/exception.filter';
import { securityHeaders } from './common/security-headers';
import type { Env } from './config/env';
import { createMetrics, metricsMiddleware, serveMetrics } from './infra/metrics';

/**
 * Behind nginx and the Next.js /v1 rewrite, TRUST_PROXY_HOPS=0 makes every request share one IP,
 * turning the per-IP OTP and order-intent limits into platform-wide limits.
 */
export function proxyWarning(env: Env): string | null {
  return env.NODE_ENV === 'production' && env.TRUST_PROXY_HOPS === 0
    ? 'TRUST_PROXY_HOPS=0 in production: OTP and order-intent per-IP limits will see the proxy address'
    : null;
}

/** Builds the API application (used by main.ts and by integration tests). */
export async function createApp(env: Env): Promise<NestExpressApplication> {
  // Nest types its options as a class, but documents and expects a plain object here.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(env), {
    bufferLogs: true,
    // The WooCommerce plugin signs the exact body bytes (M1.10, Q193).
    rawBody: true,
  });
  // ADR 0076: the plugin sends a size-chart file as raw bytes (signed like any plugin body); the
  // limit is the file cap plus room. Only this content type, so JSON keeps its default limit.
  app.useBodyParser('raw', {
    type: 'application/octet-stream',
    limit: SIZE_CHART_MAX_BYTES + 1024,
  });
  // ADR 0086: a voice search is the WAV file itself.
  app.useBodyParser('raw', { type: VOICE_CONTENT_TYPE, limit: VOICE_MAX_BYTES });
  const logger = app.get(Logger);
  app.useLogger(logger);
  const warning = proxyWarning(env);
  if (warning) logger.warn(warning);
  app.set('trust proxy', env.TRUST_PROXY_HOPS);
  app.disable('x-powered-by');
  app.use(securityHeaders({ hsts: env.NODE_ENV === 'production' && env.COOKIE_SECURE }));
  if (env.API_METRICS_PORT) {
    const metrics = createMetrics();
    app.use(metricsMiddleware(metrics));
    const server = serveMetrics(metrics, env.API_METRICS_PORT, env.API_METRICS_HOST);
    app.getHttpServer().once('close', () => server.close());
  }
  app.use(cookieParser());
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();
  return app;
}
