import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  WALLET_MONEY_COLUMN_PRECISION,
  WALLET_MONEY_COLUMN_SCALE,
} from '../util/payment.constants';
import { User } from '../../auth/data-access/user.entity';
import { Transaction } from './transaction.entity';

@Entity('wallets')
export class Wallet {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'user_id', type: 'int', unique: true })
  userId!: number;

  @Column('decimal', {
    name: 'balance',
    precision: WALLET_MONEY_COLUMN_PRECISION,
    scale: WALLET_MONEY_COLUMN_SCALE,
    default: '0.00',
  })
  balance!: string;

  // Alias tiếng Việt theo Class Diagram
  get soDu(): string {
    return this.balance;
  }
  set soDu(val: string) {
    this.balance = val;
  }

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @OneToOne(() => User, (user) => user.wallet, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @OneToMany(() => Transaction, (tx) => tx.wallet)
  transactions?: Transaction[];
}
