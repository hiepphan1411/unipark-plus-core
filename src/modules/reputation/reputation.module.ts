import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReputationController } from './feature/reputation.controller';
import { ReputationService } from './feature/reputation.service';
import { ReputationEntry } from './data-access/reputation-entry.entity';
import { ReputationRepository } from './data-access/reputation.repository';

@Module({
  imports: [TypeOrmModule.forFeature([ReputationEntry])],
  controllers: [ReputationController],
  providers: [ReputationService, ReputationRepository],
  exports: [ReputationService],
})
export class ReputationModule {}
