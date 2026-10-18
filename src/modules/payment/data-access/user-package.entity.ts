import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../auth/data-access/user.entity';
import { ServicePackage } from './service-package.entity';

// Một lần mua gói thành công (PaymentService.purchasePackage) tạo thêm ĐÚNG 1 bản ghi ở đây.
// Cộng dồn: gói mua khi còn gói cũ bắt đầu từ hạn xa nhất hiện có (startsAt), nên các bản ghi
// nối liền nhau - "còn hiệu lực" = còn ÍT NHẤT 1 bản ghi expiresAt > NOW() vẫn đúng.
// (xem PaymentService.hasActivePackage)
@Entity('user_packages')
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

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @ManyToOne(() => ServicePackage, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'package_id' })
  servicePackage?: ServicePackage;
}
