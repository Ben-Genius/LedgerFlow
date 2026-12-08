import type { INestApplication } from '@nestjs/common';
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
  app.use(cookieParser());
  app.enableCors({
    origin: env.FRONTEND_ORIGIN,
    credentials: true, // the refresh token travels as a cookie
  });
  app.enableShutdownHooks();
  return app;
}
