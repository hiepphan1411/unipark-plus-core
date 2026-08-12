import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { UserRole } from '../util/auth.constants';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  email!: string;

  @Column()
  passwordHash!: string;

  @Column({ type: 'varchar', default: UserRole.STUDENT })
  role!: UserRole;

  @Column({ type: 'varchar', nullable: true })
  hoTen!: string | null;

  @Column({ type: 'varchar', nullable: true })
  soDienThoai!: string | null;

  @Column({ type: 'int', default: 0 })
  tokenVersion!: number;

  @Column({ type: 'int', default: 0 })
  diemUyTin!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
