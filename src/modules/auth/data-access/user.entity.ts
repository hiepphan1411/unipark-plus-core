import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Gender, UserRole, UserStatus } from '../util/auth.constants';
import { Wallet } from '../../payment/data-access/wallet.entity';
import { Vehicle } from '../../vehicle-checkin/data-access/vehicle.entity';
import { RfidCard } from '../../vehicle-checkin/data-access/rfid-card.entity';
import { ReputationEvent } from '../../reputation/data-access/reputation-event.entity';

export const USER_ID_NUMBER_UNIQUE_INDEX = 'UQ_users_user_id_number';

@Entity('users')
@Index(USER_ID_NUMBER_UNIQUE_INDEX, ['userIdNumber'], {
  unique: true,
  where: `user_id_number IS NOT NULL`,
})
export class User {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'user_id_number', type: 'varchar', nullable: true })
  userIdNumber!: string | null;

  @Column({ name: 'email', unique: true })
  email!: string;

  @Column({ name: 'pwd_hash' })
  pwdHash!: string;

  // Alias tương thích với Class Diagram (passwordHash)
  get passwordHash(): string {
    return this.pwdHash;
  }
  set passwordHash(val: string) {
    this.pwdHash = val;
  }

  @Column({ name: 'full_name', type: 'varchar', nullable: true })
  fullName!: string | null;

  // Alias tiếng Việt theo Class Diagram
  get hoTen(): string | null {
    return this.fullName;
  }
  set hoTen(val: string | null) {
    this.fullName = val;
  }

  @Column({ name: 'phone_number', type: 'varchar', nullable: true })
  phoneNumber!: string | null;

  // Alias tiếng Việt theo Class Diagram
  get soDienThoai(): string | null {
    return this.phoneNumber;
  }
  set soDienThoai(val: string | null) {
    this.phoneNumber = val;
  }

  @Column({ name: 'gender', type: 'varchar', nullable: true })
  gender!: Gender | null;

  // Alias tiếng Việt theo Class Diagram
  get gioiTinh(): Gender | null {
    return this.gender;
  }
  set gioiTinh(val: Gender | null) {
    this.gender = val;
  }

  // Lưu dạng chuỗi 'YYYY-MM-DD' (cột date của Postgres) - không kèm giờ/múi giờ để
  // ngày sinh không bị lệch 1 ngày khi client ở múi giờ khác.
  @Column({ name: 'date_of_birth', type: 'date', nullable: true })
  dateOfBirth!: string | null;

  // Alias tiếng Việt theo Class Diagram
  get ngaySinh(): string | null {
    return this.dateOfBirth;
  }
  set ngaySinh(val: string | null) {
    this.dateOfBirth = val;
  }

  @Column({ name: 'role', type: 'varchar', default: UserRole.STUDENT })
  role!: UserRole;

  @Column({ name: 'status', type: 'varchar', default: UserStatus.ACTIVE })
  status!: UserStatus;

  @Column({ name: 'reputation_point', type: 'int', default: 100 })
  reputationPoint!: number;

  // Alias tiếng Việt theo Class Diagram
  get diemUyTin(): number {
    return this.reputationPoint;
  }
  set diemUyTin(val: number) {
    this.reputationPoint = val;
  }

  @Column({ name: 'is_delete', type: 'boolean', default: false })
  isDelete!: boolean;

  @Column({ name: 'token_version', type: 'int', default: 0 })
  tokenVersion!: number;

  @Column({ name: 'email_verified', type: 'boolean', default: false })
  emailVerified!: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @OneToOne(() => Wallet, (wallet) => wallet.user)
  wallet?: Wallet;

  @OneToMany(() => Vehicle, (vehicle) => vehicle.user)
  vehicles?: Vehicle[];

  @OneToMany(() => RfidCard, (card) => card.user)
  rfidCards?: RfidCard[];

  @OneToMany(() => ReputationEvent, (event) => event.user)
  reputationEvents?: ReputationEvent[];
}
