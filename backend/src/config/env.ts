import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).default(900),
  REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  FRONTEND_ORIGIN: z.string().url().default('http://localhost:3000'),
  /**
   * Where browsers reach this API when a proxy serves it under a path, e.g. "/api" when the
   * Next.js app forwards /api/* here (production on Vercel). Empty when called directly.
   */
  PUBLIC_PATH_PREFIX: z
    .string()
    .regex(/^(\/[a-z0-9-]+)*$/, 'PUBLIC_PATH_PREFIX must look like /api, or be empty')
    .default(''),
  /**
   * Proxies in front of the API whose X-Forwarded-For entries are trusted, so req.ip is the
   * user's address (rate limits, session records). 0 when called directly; 2 behind
   * Vercel → Render.
   */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const problems = result.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(
      `Invalid environment configuration (see backend/.env.example):\n${problems}`,
    );
  }
  return result.data;
}

/** Validated settings, read once at startup. */
export const env: Env = loadEnv();
