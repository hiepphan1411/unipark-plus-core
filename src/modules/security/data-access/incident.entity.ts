import { Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity('incidents')
export class IncidentEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'varchar', length: 50 })
  level!: string; // 'severe' | 'medium' | 'light'

  @Column({ type: 'varchar', length: 50, nullable: true })
  type!: string; // 'wrong_plate' | 'wrong_slot' | 'tailgating' | 'manual_override'

  @Column({ type: 'varchar', length: 255 })
  description!: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  plate!: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  slot!: string;

  @Column({ type: 'varchar', length: 50, default: 'pending' })
  status!: string; // 'pending' | 'resolved' | 'ignored'

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
