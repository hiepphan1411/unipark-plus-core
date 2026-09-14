import { Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity('complaints')
export class ComplaintEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'int' })
  userId!: number;

  @Column({ type: 'varchar', length: 255 })
  userName!: string; // Tên người dùng để hiển thị (tùy chọn)

  @Column({ type: 'text' })
  reason!: string;

  @Column({ type: 'varchar', length: 50, default: 'pending' })
  status!: string; // 'pending' | 'resolved' | 'rejected'

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
