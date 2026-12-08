import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting/accounting.module.js';
import { ContactsService } from './contacts.service.js';
import { InvoicesService } from './invoices.service.js';
import {
  BillsController,
  ContactsController,
  SalesInvoicesController,
} from './invoicing.controllers.js';

@Module({
  imports: [AccountingModule],
  controllers: [ContactsController, SalesInvoicesController, BillsController],
  providers: [ContactsService, InvoicesService],
})
export class InvoicingModule {}
