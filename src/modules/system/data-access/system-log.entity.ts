import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
} from 'typeorm';

@Entity('system_logs')
export class SystemLogEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'varchar', length: 50 })
  level!: string; // INFO, WARN, ERROR

  @Column({ type: 'varchar', length: 255 })
  context!: string; // Auth, Payment, System

  @Column({ type: 'text' })
  message!: string;

  @Column({ type: 'int', nullable: true })
  userId!: number;

  @Column({ type: 'varchar', length: 50, nullable: true })
  ipAddress!: string;

  @CreateDateColumn()
  timestamp!: Date;
}
