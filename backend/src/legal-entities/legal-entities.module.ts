import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting/accounting.module.js';
import { LegalEntitiesController } from './legal-entities.controller.js';
import { LegalEntitiesService } from './legal-entities.service.js';

@Module({
  imports: [AccountingModule],
  controllers: [LegalEntitiesController],
  providers: [LegalEntitiesService],
})
export class LegalEntitiesModule {}
