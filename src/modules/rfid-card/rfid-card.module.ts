import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../auth/data-access/user.entity';
import { RfidCard } from '../vehicle-checkin/data-access/rfid-card.entity';
import { RfidCardHistory } from '../admin/data-access/rfid-card-history.entity';
import { NotificationModule } from '../notification/notification.module';
import { SystemModule } from '../system/system.module';
import { RfidCardBatch } from './data-access/rfid-card-batch.entity';
import { RfidCardRequest } from './data-access/rfid-card-request.entity';
import { RfidCardOwnerRepository } from './data-access/rfid-card-owner.repository';
import { RfidCardBatchRepository } from './data-access/rfid-card-batch.repository';
import { RfidCardRequestRepository } from './data-access/rfid-card-request.repository';
import { MyRfidCardController } from './feature/my-rfid-card.controller';
import { AdminRfidCardBatchController } from './feature/admin-rfid-card-batch.controller';
import { AdminRfidCardRequestController } from './feature/admin-rfid-card-request.controller';
import { MyRfidCardService } from './feature/my-rfid-card.service';
import { RfidCardIssuanceService } from './feature/rfid-card-issuance.service';

// Thẻ RFID phía chủ thẻ (khoá, báo mất, đăng ký theo đợt) + cấp thẻ theo đợt phía quản trị.
// RfidCard/RfidCardHistory/User chỉ đăng ký entity, không import module chủ quản để tránh vòng.
@Module({
  imports: [
    TypeOrmModule.forFeature([
      RfidCardBatch,
      RfidCardRequest,
      RfidCard,
      RfidCardHistory,
      User,
    ]),
    NotificationModule,
    SystemModule,
  ],
  controllers: [
    MyRfidCardController,
    AdminRfidCardBatchController,
    AdminRfidCardRequestController,
  ],
  providers: [
    RfidCardOwnerRepository,
    RfidCardBatchRepository,
    RfidCardRequestRepository,
    MyRfidCardService,
    RfidCardIssuanceService,
  ],
})
export class RfidCardModule {}
