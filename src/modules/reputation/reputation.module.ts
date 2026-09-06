import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReputationController } from './feature/reputation.controller';
import { ReputationService } from './feature/reputation.service';
import { ReputationEvent } from './data-access/reputation-event.entity';
import { ReputationRepository } from './data-access/reputation.repository';

@Module({
  imports: [TypeOrmModule.forFeature([ReputationEvent])],
  controllers: [ReputationController],
  providers: [ReputationService, ReputationRepository],
  exports: [ReputationService],
})
export class ReputationModule {}
