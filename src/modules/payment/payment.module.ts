import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PaymentController } from './feature/payment.controller';
import { PaymentService } from './feature/payment.service';
import { Transaction } from './data-access/transaction.entity';
import { TransactionRepository } from './data-access/transaction.repository';

@Module({
  imports: [TypeOrmModule.forFeature([Transaction])],
  controllers: [PaymentController],
  providers: [PaymentService, TransactionRepository],
  exports: [PaymentService],
})
export class PaymentModule {}
