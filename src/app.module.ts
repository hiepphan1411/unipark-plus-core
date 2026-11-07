import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { envValidationSchema } from './config/env.validation';
import { PostgresModule } from './database/postgres.module';
import { MongoModule } from './database/mongo.module';
import { RedisModule } from './database/redis.module';
import { MqttModule } from './mqtt/mqtt.module';
import { AuthModule } from './modules/auth/auth.module';
import { VehicleCheckinModule } from './modules/vehicle-checkin/vehicle-checkin.module';
import { PaymentModule } from './modules/payment/payment.module';
import { ReputationModule } from './modules/reputation/reputation.module';
import { GuestModule } from './modules/guest/guest.module';
import { NotificationModule } from './modules/notification/notification.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { ConfigModule as AppConfigModule } from './modules/config/config.module';
import { SecurityModule } from './modules/security/security.module';
import { SystemModule } from './modules/system/system.module';
import { AdminModule } from './modules/admin/admin.module';
import { RfidCardModule } from './modules/rfid-card/rfid-card.module';
import { ParkingMonitorModule } from './modules/parking-monitor/parking-monitor.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      validationSchema: envValidationSchema,
      validationOptions: { abortEarly: false },
    }),
    // Khởi động scheduler cho mọi @Cron() trong app - khai một lần ở gốc, module nghiệp vụ
    // chỉ cần khai provider có @Cron() là được (xem NotificationCleanupCron).
    ScheduleModule.forRoot(),
    PostgresModule,
    MongoModule,
    RedisModule,
    MqttModule,
    AuthModule,
    VehicleCheckinModule,
    PaymentModule,
    ReputationModule,
    GuestModule,
    NotificationModule,
    DashboardModule,
    AppConfigModule,
    SecurityModule,
    SystemModule,
    AdminModule,
    RfidCardModule,
    ParkingMonitorModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
