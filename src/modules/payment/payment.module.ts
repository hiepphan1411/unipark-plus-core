import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PaymentController } from './feature/payment.controller';
import { SepayWebhookController } from './feature/sepay-webhook.controller';
import { PaymentService } from './feature/payment.service';
import { QrCodeService } from './feature/qr-code.service';
import { SepayApiKeyGuard } from './feature/sepay-api-key.guard';
import { WalletGateway } from './feature/wallet.gateway';
import { Wallet } from './data-access/wallet.entity';
import { Transaction } from './data-access/transaction.entity';
import { ServicePackage } from './data-access/service-package.entity';
import { WalletRepository } from './data-access/wallet.repository';
import { TransactionRepository } from './data-access/transaction.repository';
import { ServicePackageRepository } from './data-access/service-package.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([Wallet, Transaction, ServicePackage]),
    // register({}) - không cấu hình secret mặc định, mỗi lần sign/verify tự truyền secret
    // tương ứng (giống cách AuthModule dùng JwtService), tránh phải export JwtModule từ AuthModule.
    JwtModule.register({}),
  ],
  controllers: [PaymentController, SepayWebhookController],
  providers: [
    PaymentService,
    QrCodeService,
    SepayApiKeyGuard,
    WalletGateway,
    WalletRepository,
    TransactionRepository,
    ServicePackageRepository,
  ],
  exports: [PaymentService],
})
export class PaymentModule {}
