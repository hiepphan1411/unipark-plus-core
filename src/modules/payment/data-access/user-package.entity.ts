import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../auth/data-access/user.entity';
import {
  WALLET_MONEY_COLUMN_PRECISION,
  WALLET_MONEY_COLUMN_SCALE,
} from '../util/payment.constants';
import { ServicePackage } from './service-package.entity';
import { USER_PACKAGE_SERVICE_PACKAGE_FK } from '../util/service-package-reference.util';

// Một lần mua gói thành công (PaymentService.purchasePackage) tạo thêm ĐÚNG 1 bản ghi ở đây.
// Cộng dồn: gói mua khi còn gói cũ bắt đầu từ hạn xa nhất hiện có (startsAt), nên các bản ghi
// nối liền nhau - "còn hiệu lực" = còn ÍT NHẤT 1 bản ghi expiresAt > NOW() vẫn đúng.
// (xem PaymentService.hasActivePackage). Gói đã hủy (cancelledAt) không còn được tính.
@Entity('user_packages')
@Index('IDX_user_packages_package_id', ['packageId'])
export class UserPackage {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'user_id', type: 'int' })
  userId!: number;

  @Column({ name: 'package_id', type: 'int' })
  packageId!: number;

  @CreateDateColumn({ name: 'purchased_at' })
  purchasedAt!: Date;

  /** Mốc bắt đầu hiệu lực - bằng purchasedAt nếu mua lúc không còn gói, ngược lại nối sau gói cũ. */
  @Column({ name: 'starts_at', type: 'timestamptz', nullable: true })
  startsAt!: Date | null;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  /** Hết hạn thì cron tự mua lại đúng gói này từ ví (PackageAutoRenewCron). */
  @Column({ name: 'auto_renew', type: 'boolean', default: true })
  autoRenew!: boolean;

  /** Cron đã xử lý lần hết hạn của bản ghi này (thành công hay thất bại) - chống gia hạn/báo lặp. */
  @Column({
    name: 'auto_renew_handled_at',
    type: 'timestamptz',
    nullable: true,
  })
  autoRenewHandledAt!: Date | null;

  /** Gói hết hiệu lực khi hoàn vào ví thành công, được ghi cùng transaction với tiền hoàn. */
  @Column({ name: 'refunded_at', type: 'timestamptz', nullable: true })
  refundedAt!: Date | null;

  /**
   * Số tiền THỰC TRẢ lúc mua - hoàn tiền khi hủy tính trên số này, không theo giá hiện tại của
   * gói (Admin có thể đổi giá sau đó). Null với bản ghi cũ chưa được migration ghép giá.
   */
  @Column('decimal', {
    name: 'price_paid',
    precision: WALLET_MONEY_COLUMN_PRECISION,
    scale: WALLET_MONEY_COLUMN_SCALE,
    nullable: true,
  })
  pricePaid!: string | null;

  /** Giao dịch PACKAGE_PURCHASE đã trừ ví cho lần mua này. */
  @Column({ name: 'purchase_transaction_id', type: 'int', nullable: true })
  purchaseTransactionId!: number | null;

  /** Thời điểm người dùng hủy gói - từ lúc này gói hết hiệu lực. */
  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  /** Số tiền đã hoàn về ví cho riêng bản ghi này (0 nếu thuộc diện không hoàn). */
  @Column('decimal', {
    name: 'refund_amount',
    precision: WALLET_MONEY_COLUMN_PRECISION,
    scale: WALLET_MONEY_COLUMN_SCALE,
    nullable: true,
  })
  refundAmount!: string | null;

  /** Giao dịch REFUND đã cộng tiền vào ví (một lần hủy dùng chung một giao dịch). */
  @Column({ name: 'refund_transaction_id', type: 'int', nullable: true })
  refundTransactionId!: number | null;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @ManyToOne(() => ServicePackage, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'package_id',
    foreignKeyConstraintName: USER_PACKAGE_SERVICE_PACKAGE_FK,
  })
  servicePackage?: ServicePackage;
}
