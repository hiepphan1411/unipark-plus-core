import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReputationEvent } from './data-access/reputation-event.entity';
import { ReputationRepository } from './data-access/reputation.repository';
import { ReputationController } from './feature/reputation.controller';
import { ReputationService } from './feature/reputation.service';
import { ComplaintEntity } from './data-access/complaint.entity';

@Module({
  imports: [TypeOrmModule.forFeature([ReputationEvent, ComplaintEntity])],
  controllers: [ReputationController],
  providers: [ReputationService, ReputationRepository],
  exports: [ReputationService],
})
export class ReputationModule {}
