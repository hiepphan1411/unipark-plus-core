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
import { DevicePlatform } from '../util/notification.constants';

@Entity('user_fcm_tokens')
// Lấy toàn bộ token của 1 user mỗi lần gửi push - index theo userId là truy vấn nóng nhất.
@Index('IDX_user_fcm_tokens_user_id', ['userId'])
export class UserFcmToken {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'int' })
  userId!: number;

  // Registration token do Firebase SDK phía client sinh. Unique trên toàn bảng: cùng một thiết
  // bị đăng nhập tài khoản khác thì token được chuyển chủ, không tạo thêm dòng mới.
  @Column({ name: 'fcm_token', type: 'varchar', unique: true })
  fcmToken!: string;

  @Column({ name: 'device_name', type: 'varchar', nullable: true })
  deviceName!: string | null;

  @Column({ name: 'platform', type: 'varchar' })
  platform!: DevicePlatform;

  @Column({ name: 'last_used_at', type: 'timestamptz' })
  lastUsedAt!: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;
}
