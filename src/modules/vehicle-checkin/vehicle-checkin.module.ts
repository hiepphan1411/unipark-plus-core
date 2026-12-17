import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpModule } from '@nestjs/axios';
import { JwtModule } from '@nestjs/jwt';
import { MqttModule } from '../../mqtt/mqtt.module';
import { AuthModule } from '../auth/auth.module';
import { PaymentModule } from '../payment/payment.module';
import { NotificationModule } from '../notification/notification.module';
import { ReputationModule } from '../reputation/reputation.module';
import { ConfigModule as AppConfigModule } from '../config/config.module';
import { VehicleCheckinController } from './feature/vehicle-checkin.controller';
import { VehicleCheckinService } from './feature/vehicle-checkin.service';
import { ParkingSlotService } from './feature/parking-slot.service';
import { FaceEvidenceCleanupCron } from './feature/face-evidence-cleanup.cron';
import { PlateDataCleanupCron } from './feature/plate-data-cleanup.cron';
import { StaleSessionAlertCron } from './feature/stale-session-alert.cron';
import { FaceAccessLogService } from './feature/face-access-log.service';
import { GateAuditService } from './feature/gate-audit.service';
import { GateAuditController } from './feature/gate-audit.controller';
import { GateAuditIntegrityCron } from './feature/gate-audit-integrity.cron';
import { GateAuditLogRepository } from './data-access/gate-audit-log.repository';
import { GateAuditLog } from './data-access/gate-audit-log.entity';
import { LostVehicleReport } from './data-access/lost-vehicle-report.entity';
import { LostVehicleReportEvent } from './data-access/lost-vehicle-report-event.entity';
import { LostVehicleReportRepository } from './data-access/lost-vehicle-report.repository';
import { LostVehicleService } from './feature/lost-vehicle.service';
import { LostVehicleController } from './feature/lost-vehicle.controller';
import { WalkInFlowService } from './feature/walk-in-flow.service';
import { WalkInController } from './feature/walk-in.controller';
import { SystemModule } from '../system/system.module';
import { AiRecognitionService } from './feature/ai-recognition.service';
import { CameraCaptureService } from './feature/camera-capture.service';
import { GateEventListenerService } from './feature/gate-event-listener.service';
import { PhoneTapService } from './feature/phone-tap.service';
import { GateLaneLockRepository } from './data-access/gate-lane-lock.repository';
import { PhoneTapRepository } from './data-access/phone-tap.repository';
import { GateMonitorGateway } from './feature/gate-monitor.gateway';
import { DevParkingFlowController } from './feature/dev-parking-flow.controller';
import { DevParkingFlowService } from './feature/dev-parking-flow.service';
import { DevParkingFlowGateway } from './feature/dev-parking-flow.gateway';
import { VehicleCheckinSeederService } from './feature/vehicle-checkin-seeder.service';
import { Vehicle } from './data-access/vehicle.entity';
import { ParkingSession } from './data-access/parking-session.entity';
import { CameraConfig } from './data-access/camera-config.entity';
import { Gate } from './data-access/gate.entity';
import { RfidCard } from './data-access/rfid-card.entity';
import { VehicleCheckinRepository } from './data-access/vehicle-checkin.repository';
import { RfidRecognitionAttemptRepository } from './data-access/rfid-recognition-attempt.repository';
import { User } from '../auth/data-access/user.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Vehicle,
      ParkingSession,
      CameraConfig,
      Gate,
      RfidCard,
      User,
      GateAuditLog,
      LostVehicleReport,
      LostVehicleReportEvent,
    ]),
    MqttModule,
    HttpModule.register({ timeout: 15000 }),
    AuthModule,
    // register({}) - không cấu hình secret mặc định, GateMonitorGateway tự truyền secret khi
    // verify (giống cách WalletGateway dùng ở module payment), tránh phải export JwtModule
    // từ AuthModule.
    JwtModule.register({}),
    // forwardRef: PaymentModule giờ cũng cần gọi ngược lại VehicleCheckinService (webhook
    // SePay xác nhận thanh toán QR checkout của khách vãng lai) - xem comment tương ứng ở
    // payment.module.ts.
    forwardRef(() => PaymentModule),
    // Push/in-app khi xe vào - ra bãi. NotificationModule không import ngược module này nên không vòng.
    NotificationModule,
    // Trừ điểm uy tín khi gửi qua đêm. ReputationModule không import ngược module này.
    ReputationModule,
    AppConfigModule,
    // Sức chứa bãi (parking.totalSlots) để tính số chỗ trống đẩy ra LED 4 số của ESP32
    SystemModule,
  ],
  controllers: [
    VehicleCheckinController,
    DevParkingFlowController,
    WalkInController,
    GateAuditController,
    LostVehicleController,
  ],
  providers: [
    DevParkingFlowService,
    DevParkingFlowGateway,
    VehicleCheckinService,
    ParkingSlotService,
    WalkInFlowService,
    VehicleCheckinRepository,
    RfidRecognitionAttemptRepository,
    GateLaneLockRepository,
    PhoneTapRepository,
    PhoneTapService,
    AiRecognitionService,
    CameraCaptureService,
    GateEventListenerService,
    GateMonitorGateway,
    VehicleCheckinSeederService,
    FaceEvidenceCleanupCron,
    PlateDataCleanupCron,
    StaleSessionAlertCron,
    FaceAccessLogService,
    GateAuditLogRepository,
    GateAuditService,
    GateAuditIntegrityCron,
    LostVehicleReportRepository,
    LostVehicleService,
  ],
  exports: [VehicleCheckinService, GateMonitorGateway],
})
export class VehicleCheckinModule {}
