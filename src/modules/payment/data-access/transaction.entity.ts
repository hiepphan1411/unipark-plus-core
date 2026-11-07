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
  WALLET_MONEY_COLUMN_PRECISION,
  WALLET_MONEY_COLUMN_SCALE,
} from '../util/payment.constants';
import { Wallet } from './wallet.entity';

@Entity('transactions')
export class Transaction {
  @PrimaryGeneratedColumn()
  id!: number;

  // Guests pay parking directly by bank transfer and do not own a wallet.
  @Column({ name: 'wallet_id', type: 'int', nullable: true })
  walletId!: number | null;

  @Column('decimal', {
    name: 'amount',
    precision: WALLET_MONEY_COLUMN_PRECISION,
    scale: WALLET_MONEY_COLUMN_SCALE,
  })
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

  // Nội dung chuyển khoản dùng để đối soát với webhook SePay. Chỉ có ở giao dịch TOPUP.
  @Column({
    name: 'reference_code',
    type: 'varchar',
    nullable: true,
    unique: true,
  })
  referenceCode!: string | null;

  // Trường "id" trong payload webhook SePay - dùng để chống xử lý trùng lặp.
  // bigint được TypeORM/pg trả về dạng string để tránh mất độ chính xác.
  @Column({
    name: 'sepay_transaction_id',
    type: 'bigint',
    nullable: true,
    unique: true,
  })
  sepayTransactionId!: string | null;

  @Column({ name: 'sepay_raw_payload', type: 'jsonb', nullable: true })
  sepayRawPayload!: Record<string, unknown> | null;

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
