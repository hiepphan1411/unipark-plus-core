import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import {
  PaymentMethod,
  TransactionStatus,
  TransactionType,
} from '../util/payment.constants';
import { Wallet } from './wallet.entity';

@Entity('transactions')
export class Transaction {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'wallet_id', type: 'uuid' })
  walletId!: string;

  @Column({ name: 'amount', type: 'decimal', precision: 12, scale: 2 })
  amount!: string;

  @Column({
    name: 'type',
    type: 'varchar',
    default: TransactionType.PARKING_FEE,
  })
  type!: TransactionType;

  @Column({
    name: 'status',
    type: 'varchar',
    default: TransactionStatus.PENDING,
  })
  status!: TransactionStatus;

  @Column({ name: 'reference_code', type: 'varchar', nullable: true })
  referenceCode?: string | null;

  @Column({ name: 'sepay_transaction_id', type: 'bigint', nullable: true })
  sepayTransactionId?: number | null;

  @Column({ name: 'sepay_raw_payload', type: 'text', nullable: true })
  sepayRawPayload?: string | null;

  // Giữ tương thích ngược với repository/service cũ
  @Column({ name: 'user_id', type: 'int', nullable: true })
  userId?: number | null;

  @Column({
    name: 'method',
    type: 'varchar',
    default: PaymentMethod.WALLET,
    nullable: true,
  })
  method?: PaymentMethod | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @ManyToOne(() => Wallet, (wallet) => wallet.transactions, {
    onDelete: 'CASCADE',
    nullable: true,
  })
  @JoinColumn({ name: 'wallet_id' })
  wallet?: Wallet;
}
