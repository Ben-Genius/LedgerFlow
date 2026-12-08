import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { env } from '../config/env.js';
import { type Prisma, PrismaClient } from '../generated/prisma/client.js';

export interface TenantContext {
  /** The signed-in user. */
  userId: string;
  /** The organisation the request works in. Omit for user-level reads ("my organisations"). */
  organisationId?: string;
}

export type Tx = Prisma.TransactionClient;

/**
 * Database access. The app connects as the restricted role "ledgerflow_app", so Row-Level
 * Security applies to every query: tenant tables return nothing unless the query runs inside
 * withContext().
 */
/**
 * Prisma's default 5 s limit is too tight for a multi-step request (such as sign-up) over a
 * slow link to the London database. 15 s still ends a stuck transaction, and its locks, quickly.
 */
const TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 15_000 } as const;

/**
 * node-postgres closes idle connections after 10 s by default, so nearly every page visit
 * paid the ~2 s connection cost again. Keep them for 5 minutes instead.
 */
const POOL_OPTIONS = {
  connectionString: env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 300_000,
  connectionTimeoutMillis: 10_000,
  keepAlive: true,
} as const;
const WARM_CONNECTIONS = 4;

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    super({ adapter: new PrismaPg(POOL_OPTIONS) });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    // Opening a connection to the London database costs ~2 s (TLS + auth), so open a few
    // now, in parallel, rather than on the first requests a user makes.
    await Promise.all(
      Array.from({ length: WARM_CONNECTIONS }, () =>
        this.$transaction([this.$queryRaw`SELECT 1`]),
      ),
    ).catch((error: unknown) => this.logger.warn(`Pool warm-up failed: ${String(error)}`));
    this.logger.log('Connected to PostgreSQL');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /**
   * Runs `fn` in a transaction whose RLS settings identify the user and organisation.
   * The settings are transaction-local: they end with the transaction and never carry over
   * to another request sharing the pooled connection.
   */
  withContext<T>(
    context: TenantContext,
    fn: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    return this.$transaction(
      async (tx) => {
        await setTenantContext(tx, context);
        return fn(tx);
      },
      TRANSACTION_OPTIONS,
    );
  }
}

/** Sets the RLS settings on an open transaction. Can be called again to change them. */
export async function setTenantContext(
  tx: Tx,
  context: TenantContext,
): Promise<void> {
  await tx.$queryRaw`
    SELECT set_config('app.user_id', ${context.userId}, true),
           set_config('app.organisation_id', ${context.organisationId ?? ''}, true)
  `;
}
