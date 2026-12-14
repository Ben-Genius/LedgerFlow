import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';

/** Settings shared by the real server (main.ts) and the end-to-end tests. */
export function configureApp(app: INestApplication): INestApplication {
  if (env.TRUST_PROXY_HOPS > 0) {
    // Express setting: take the client address from the trusted proxies' X-Forwarded-For.
    (app.getHttpAdapter().getInstance() as { set(key: string, value: unknown): void }).set(
      'trust proxy',
      env.TRUST_PROXY_HOPS,
    );
  }
  // Express's default JSON limit is 100 KB; a transaction import sends up to IMPORT_MAX_ROWS
  // (2,000) rows in one body, which runs to around 1 MB. Registered before init, so Nest's own
  // JSON parser is skipped and this one applies.
  (app as NestExpressApplication).useBodyParser('json', { limit: '5mb' });
  app.use(cookieParser());
  app.enableCors({
    origin: env.FRONTEND_ORIGIN,
    credentials: true, // the refresh token travels as a cookie
  });
  app.enableShutdownHooks();
  return app;
}
