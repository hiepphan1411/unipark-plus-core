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

// Một lần mua gói thành công (PaymentService.purchasePackage) tạo thêm ĐÚNG 1 bản ghi ở đây -
// không gộp/nối dài. 1 user có thể sở hữu nhiều gói cùng lúc, cộng dồn; "còn hiệu lực" = còn
// ÍT NHẤT 1 bản ghi expiresAt > NOW() (xem PaymentService.hasActivePackage).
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

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @ManyToOne(() => ServicePackage, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'package_id' })
  servicePackage?: ServicePackage;
}
