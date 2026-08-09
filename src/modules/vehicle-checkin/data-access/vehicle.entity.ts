import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('vehicles')
export class Vehicle {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  plateNumber!: string;

  @Column({ nullable: true })
  ownerId?: string;

  @CreateDateColumn()
  createdAt!: Date;
}
