import { ReputationModule } from '../reputation/reputation.module';
import { forwardRef, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { VehicleCheckinModule } from '../vehicle-checkin/vehicle-checkin.module';
import { NotificationModule } from '../notification/notification.module';
import { SystemModule } from '../system/system.module';
import { PaymentController } from './feature/payment.controller';
import { SepayWebhookController } from './feature/sepay-webhook.controller';
import { DevWalletFlowController } from './feature/dev-wallet-flow.controller';
import { PaymentService } from './feature/payment.service';
import { PackageAutoRenewCron } from './feature/package-auto-renew.cron';
import { QrCodeService } from './feature/qr-code.service';
import { SepayApiKeyGuard } from './feature/sepay-api-key.guard';
import { WalletGateway } from './feature/wallet.gateway';
import { Wallet } from './data-access/wallet.entity';
import { Transaction } from './data-access/transaction.entity';
import { ServicePackage } from './data-access/service-package.entity';
import { UserPackage } from './data-access/user-package.entity';
import { PackageRefundRequest } from './data-access/package-refund-request.entity';
import { WalletRepository } from './data-access/wallet.repository';
import { TransactionRepository } from './data-access/transaction.repository';
import { ServicePackageRepository } from './data-access/service-package.repository';
import { UserPackageRepository } from './data-access/user-package.repository';
import { PackageRefundRequestRepository } from './data-access/package-refund-request.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Wallet,
      Transaction,
      ServicePackage,
      UserPackage,
      PackageRefundRequest,
    ]),
    // register({}) - không cấu hình secret mặc định, mỗi lần sign/verify tự truyền secret
    // tương ứng (giống cách AuthModule dùng JwtService), tránh phải export JwtModule từ AuthModule.
    JwtModule.register({}),
    // forwardRef: VehicleCheckinModule đã import PaymentModule (cần PaymentService để trừ
    // ví/kiểm tra gói) - chiều này cần ngược lại vì webhook SePay phải gọi được
    // VehicleCheckinService.confirmSepayPayment khi khách vãng lai quét QR checkout.
    forwardRef(() => VehicleCheckinModule),
    // Báo kết quả tự gia hạn gói. NotificationModule không import ngược PaymentModule.
    NotificationModule,
    // SystemParametersService đọc PACKAGE_REFUND_WINDOW_HOURS/PACKAGE_REFUND_ALLOW_IF_USED.
    SystemModule,
    ReputationModule,
  ],
  controllers: [
    PaymentController,
    SepayWebhookController,
    DevWalletFlowController,
  ],
  providers: [
    PaymentService,
    PackageAutoRenewCron,
    QrCodeService,
    SepayApiKeyGuard,
    WalletGateway,
    WalletRepository,
    TransactionRepository,
    ServicePackageRepository,
    UserPackageRepository,
    PackageRefundRequestRepository,
  ],
  exports: [PaymentService],
})
export class PaymentModule {}
