import { Module } from '@nestjs/common';
import { ChartOfAccountsController } from './chart-of-accounts/chart-of-accounts.controller.js';
import { ChartOfAccountsService } from './chart-of-accounts/chart-of-accounts.service.js';
import { JournalsController } from './journals/journals.controller.js';
import { JournalsService } from './journals/journals.service.js';
import { PeriodsController } from './periods/periods.controller.js';
import { PeriodsService } from './periods/periods.service.js';
import { ReportsController } from './reports/reports.controller.js';
import { ReportsService } from './reports/reports.service.js';

@Module({
  controllers: [
    ChartOfAccountsController,
    JournalsController,
    PeriodsController,
    ReportsController,
  ],
  providers: [
    ChartOfAccountsService,
    JournalsService,
    PeriodsService,
    ReportsService,
  ],
  exports: [ChartOfAccountsService, PeriodsService, JournalsService],
})
export class AccountingModule {}
