import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

// Cấu hình hệ thống dạng key-value - danh mục key và giới hạn nằm ở system-settings.constants.ts
@Entity('system_settings')
export class SystemSetting {
  @PrimaryColumn({ name: 'key', type: 'varchar', length: 100 })
  key!: string;

  @Column({ name: 'value', type: 'jsonb' })
  value!: number;

  @Column({ name: 'updated_by', type: 'int', nullable: true })
  updatedBy!: number | null;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp with time zone' })
  updatedAt!: Date;
}
