import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { OtpPurpose } from '../util/auth.constants';

@Entity('otp_codes')
export class OtpCode {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column()
  userId!: number;

  // HMAC-SHA256 hex digest - KHÔNG bao giờ lưu OTP dạng plaintext.
  @Column()
  codeHash!: string;

  @Column({ type: 'varchar' })
  purpose!: OtpPurpose;

  @Column({ type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ type: 'int', default: 0 })
  attemptCount!: number;

  @Column({ type: 'boolean', default: false })
  used!: boolean;

  @CreateDateColumn()
  createdAt!: Date;
}
