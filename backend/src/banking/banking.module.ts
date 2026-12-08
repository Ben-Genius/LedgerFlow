import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting/accounting.module.js';
import {
  FinancialAccountsController,
  TransactionsController,
} from './banking.controllers.js';
import { FinancialAccountsService } from './financial-accounts.service.js';
import { TransactionsService } from './transactions.service.js';

@Module({
  imports: [AccountingModule],
  controllers: [FinancialAccountsController, TransactionsController],
  providers: [FinancialAccountsService, TransactionsService],
})
export class BankingModule {}
