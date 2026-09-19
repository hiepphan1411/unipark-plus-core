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
  NOTIFICATION_TITLE_MAX_LENGTH,
  NotificationType,
} from '../util/notification.constants';

@Entity('notifications')
// Truy vấn duy nhất của màn hình thông báo là "của tôi, mới nhất trước" - index theo đúng cặp
// cột đó để không phải quét cả bảng khi số thông báo lớn dần.
@Index('IDX_notifications_user_id_created_at', ['userId', 'createdAt'])
// CronJob dọn thông báo cũ lọc theo createdAt trên toàn bảng nên cần index riêng cho cột này.
@Index('IDX_notifications_created_at', ['createdAt'])
export class Notification {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'int' })
  userId!: number;

  @Column({
    name: 'title',
    type: 'varchar',
    length: NOTIFICATION_TITLE_MAX_LENGTH,
  })
  title!: string;

  @Column({ name: 'body', type: 'text' })
  body!: string;

  @Column({ name: 'type', type: 'varchar' })
  type!: NotificationType;

  // Dữ liệu điều hướng kèm theo (sessionId, violationId...) - client đọc để mở đúng màn hình
  // khi người dùng tap vào thông báo. Chỉ nhận string vì FCM data payload không hỗ trợ kiểu khác.
  @Column({ name: 'data', type: 'jsonb', nullable: true })
  data!: Record<string, string> | null;

  @Column({ name: 'is_read', type: 'boolean', default: false })
  isRead!: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;
}
