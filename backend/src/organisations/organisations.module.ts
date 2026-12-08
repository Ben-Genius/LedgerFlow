import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting/accounting.module.js';
import { OnboardingService } from './onboarding.service.js';

@Module({
  imports: [AccountingModule],
  providers: [OnboardingService],
  exports: [OnboardingService],
})
export class OrganisationsModule {}
