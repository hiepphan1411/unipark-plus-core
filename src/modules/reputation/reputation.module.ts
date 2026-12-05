import { LedgerIntegrityCron } from './feature/ledger-integrity.cron';
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReputationEvent } from './data-access/reputation-event.entity';
import { ReputationComplaint } from './data-access/reputation-complaint.entity';
import { ReputationEventRepository } from './data-access/reputation-event.repository';
import { ReputationComplaintRepository } from './data-access/reputation-complaint.repository';
import { ReputationLookupRepository } from './data-access/reputation-lookup.repository';
import { ReputationEventAppendOnlySubscriber } from './data-access/reputation-event-append-only.subscriber';
import { ReputationController } from './feature/reputation.controller';
import { ComplaintController } from './feature/complaint.controller';
import { ReputationService } from './feature/reputation.service';
import { ComplaintService } from './feature/complaint.service';
import { InternalApiKeyGuard } from './feature/internal-api-key.guard';
import { ReputationGateway } from './feature/reputation.gateway';
import { User } from '../auth/data-access/user.entity';
import { Vehicle } from '../vehicle-checkin/data-access/vehicle.entity';
import { CameraConfig } from '../vehicle-checkin/data-access/camera-config.entity';
import { NotificationModule } from '../notification/notification.module';
import { SystemModule } from '../system/system.module';

@Module({
  imports: [
    // User/Vehicle/CameraConfig chỉ để khóa dòng user và tra chủ xe - không import module chủ quản để tránh vòng
    TypeOrmModule.forFeature([
      ReputationEvent,
      ReputationComplaint,
      User,
      Vehicle,
      CameraConfig,
    ]),
    JwtModule.register({}),
    NotificationModule,
    SystemModule,
  ],
  controllers: [ReputationController, ComplaintController],
  providers: [
    ReputationService,
    ComplaintService,
    InternalApiKeyGuard,
    ReputationGateway,
    ReputationEventRepository,
    ReputationComplaintRepository,
    ReputationLookupRepository,
    ReputationEventAppendOnlySubscriber,
    LedgerIntegrityCron,
  ],
  // VehicleCheckinModule inject để ghi CHECKIN_CLEAN sau mỗi lượt ra
  exports: [ReputationService],
})
export class ReputationModule {}
