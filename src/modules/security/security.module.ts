import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IncidentController } from './feature/incident/incident.controller';
import { IncidentService } from './feature/incident/incident.service';
import { IncidentEntity } from './data-access/incident.entity';

@Module({
  imports: [TypeOrmModule.forFeature([IncidentEntity])],
  controllers: [IncidentController],
  providers: [IncidentService]
})
export class SecurityModule {}
