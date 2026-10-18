import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { RefundMethod, RefundRequestStatus } from '../util/payment.constants';
import { User } from '../../auth/data-access/user.entity';
import { UserPackage } from './user-package.entity';
import { Transaction } from './transaction.entity';

// Một lần hoàn thành công cho mỗi lần mua gói, ghi cùng transaction với ví.
@Entity('package_refund_requests')
@Unique('UQ_package_refund_requests_user_package', ['userPackageId'])
export class PackageRefundRequest {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'user_package_id', type: 'int' })
  userPackageId!: number;

  @Column({ name: 'user_id', type: 'int' })
  userId!: number;

  @Column({ name: 'amount', type: 'decimal', precision: 15, scale: 2 })
  amount!: string;

  @Column({
    name: 'refund_method',
    type: 'varchar',
    default: RefundMethod.WALLET,
  })
  refundMethod!: RefundMethod;

  @Column({
    name: 'status',
    type: 'varchar',
    default: RefundRequestStatus.COMPLETED,
  })
  status!: RefundRequestStatus;

  @Column({ name: 'transaction_id', type: 'int', nullable: true })
  transactionId!: number | null;

  @CreateDateColumn({ name: 'requested_at', type: 'timestamptz' })
  requestedAt!: Date;

  @Column({ name: 'processed_at', type: 'timestamptz' })
  processedAt!: Date;

  @ManyToOne(() => UserPackage, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_package_id' })
  userPackage?: UserPackage;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @ManyToOne(() => Transaction, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'transaction_id' })
  transaction?: Transaction | null;
}
