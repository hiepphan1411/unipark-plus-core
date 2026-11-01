import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { NotificationModule } from '../notification/notification.module';
import { SystemModule } from '../system/system.module';
import { User } from '../auth/data-access/user.entity';
import { Vehicle } from '../vehicle-checkin/data-access/vehicle.entity';
import { RfidCard } from '../vehicle-checkin/data-access/rfid-card.entity';
import { CameraConfig } from '../vehicle-checkin/data-access/camera-config.entity';
import { ServicePackage } from '../payment/data-access/service-package.entity';
import { RfidCardHistory } from './data-access/rfid-card-history.entity';
import { GuardShift } from './data-access/guard-shift.entity';
import { GuardLeaveRequest } from './data-access/guard-leave.entity';
import { AdminUserRepository } from './data-access/admin-user.repository';
import { AdminRfidRepository } from './data-access/admin-rfid.repository';
import { AdminVehicleRepository } from './data-access/admin-vehicle.repository';
import { AdminPackageRepository } from './data-access/admin-package.repository';
import { AdminFinanceRepository } from './data-access/admin-finance.repository';
import { AdminCameraRepository } from './data-access/admin-camera.repository';
import { GuardShiftRepository } from './data-access/guard-shift.repository';
import { GuardLeaveRepository } from './data-access/guard-leave.repository';
import { AdminReportRepository } from './data-access/admin-report.repository';
import { AdminAuditService } from './feature/admin-audit.service';
import { AdminUsersController } from './feature/admin-users.controller';
import { AdminUsersService } from './feature/admin-users.service';
import { AdminRfidController } from './feature/admin-rfid.controller';
import { AdminRfidService } from './feature/admin-rfid.service';
import { AdminVehiclesController } from './feature/admin-vehicles.controller';
import { AdminVehiclesService } from './feature/admin-vehicles.service';
import { AdminPackagesController } from './feature/admin-packages.controller';
import { AdminPackagesService } from './feature/admin-packages.service';
import { AdminFinanceController } from './feature/admin-finance.controller';
import { AdminFinanceService } from './feature/admin-finance.service';
import { AdminCamerasController } from './feature/admin-cameras.controller';
import { AdminCamerasService } from './feature/admin-cameras.service';
import { AdminShiftsController } from './feature/admin-shifts.controller';
import { AdminShiftsService } from './feature/admin-shifts.service';
import { AdminShiftSchedulerService } from './feature/admin-shift-scheduler.service';
import { GuardShiftsController } from './feature/guard-shifts.controller';
import { GuardLeaveService } from './feature/guard-leave.service';
import { GuardShiftNotifier } from './feature/guard-shift-notifier.service';
import { AdminReportsController } from './feature/admin-reports.controller';
import { AdminReportsService } from './feature/admin-reports.service';

// Màn quản trị: đọc/ghi bảng của nhiều module qua repository riêng, không đụng service nghiệp vụ
// của VehicleCheckin/Payment (đang được phát triển song song ở nhánh khác)
@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      Vehicle,
      RfidCard,
      CameraConfig,
      ServicePackage,
      RfidCardHistory,
      GuardShift,
      GuardLeaveRequest,
    ]),
    HttpModule.register({ timeout: 8000 }),
    AuthModule,
    NotificationModule,
    SystemModule,
  ],
  controllers: [
    AdminUsersController,
    AdminRfidController,
    AdminVehiclesController,
    AdminPackagesController,
    AdminFinanceController,
    AdminCamerasController,
    AdminShiftsController,
    GuardShiftsController,
    AdminReportsController,
  ],
  providers: [
    AdminAuditService,
    AdminUserRepository,
    AdminRfidRepository,
    AdminVehicleRepository,
    AdminPackageRepository,
    AdminFinanceRepository,
    AdminCameraRepository,
    GuardShiftRepository,
    GuardLeaveRepository,
    AdminReportRepository,
    AdminUsersService,
    AdminRfidService,
    AdminVehiclesService,
    AdminPackagesService,
    AdminFinanceService,
    AdminCamerasService,
    AdminShiftsService,
    AdminShiftSchedulerService,
    GuardLeaveService,
    GuardShiftNotifier,
    AdminReportsService,
  ],
})
export class AdminModule {}
