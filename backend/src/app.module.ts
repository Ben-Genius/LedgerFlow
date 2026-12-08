import { Module } from '@nestjs/common';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AccountingModule } from './accounting/accounting.module.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { BankingModule } from './banking/banking.module.js';
import { InvoicingModule } from './invoicing/invoicing.module.js';
import { ProjectsModule } from './projects/projects.module.js';
import { TeamModule } from './team/team.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { JwtAuthGuard } from './auth/jwt-auth.guard.js';
import { LegalEntitiesModule } from './legal-entities/legal-entities.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { TenantGuard } from './tenancy/tenant.guard.js';

@Module({
  imports: [
    PrismaModule,
    // In-memory counters: correct for one API instance. Move to shared storage when scaling out.
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 120 }]),
    AuthModule,
    LegalEntitiesModule,
    AccountingModule,
    BankingModule,
    InvoicingModule,
    ProjectsModule,
    TeamModule,
    AuditModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Validates any @Body/@Query/@Param that declares a Zod schema.
    { provide: APP_PIPE, useValue: new StandardSchemaValidationPipe() },
    // Guards run in this order: rate limit, sign-in, organisation.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    // Every route needs a signed-in user unless marked @Public().
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    // Routes marked @TenantScoped() also need membership of the X-Organisation-Id organisation.
    { provide: APP_GUARD, useClass: TenantGuard },
  ],
})
export class AppModule {}
