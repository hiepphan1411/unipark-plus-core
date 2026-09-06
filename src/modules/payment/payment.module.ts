import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PaymentController } from './feature/payment.controller';
import { PaymentService } from './feature/payment.service';
import { Transaction } from './data-access/transaction.entity';
import { Wallet } from './data-access/wallet.entity';
import { ServicePackage } from './data-access/service-package.entity';
import { TransactionRepository } from './data-access/transaction.repository';

@Module({
  imports: [TypeOrmModule.forFeature([Wallet, Transaction, ServicePackage])],
  controllers: [PaymentController],
  providers: [PaymentService, TransactionRepository],
  exports: [PaymentService],
})
export class PaymentModule {}
