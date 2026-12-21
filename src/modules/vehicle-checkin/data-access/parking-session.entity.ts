import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import {
  CheckinStatus,
  CheckoutPaymentMethod,
} from '../util/vehicle-checkin.constants';
import { Vehicle } from './vehicle.entity';
import { ServicePackage } from '../../payment/data-access/service-package.entity';
import { PARKING_SESSION_SERVICE_PACKAGE_FK } from '../../payment/util/service-package-reference.util';
import { PricingRuleEntity } from '../../config/data-access/pricing-rule.entity';

export const PARKING_SESSION_PRICING_RULE_FK =
  'FK_parking_sessions_pricing_rule';

// 1 thẻ chỉ được 1 phiên chưa kết thúc - khoá ở DB để 2 lượt quẹt gần như cùng lúc (2 request
// song song cùng qua bước kiểm tra trong code) cũng không tạo được phiên thứ 2. Tạo bằng migration
// AddOneOpenSessionPerCardIndex1770000000023; khai ở đây để synchronize của dev không xoá mất.
@Index('UQ_parking_sessions_open_card_uid', ['cardUid'], {
  unique: true,
  where: `card_uid IS NOT NULL AND status IN ('checked_in', 'awaiting_payment')`,
})
@Entity('parking_sessions')
@Index('IDX_parking_sessions_package_id', ['packageId'])
export class ParkingSession {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'vehicle_id', type: 'int' })
  vehicleId!: number;

  @Column({ name: 'package_id', type: 'uuid', nullable: true })
  packageId?: string | null;

  @Column({ name: 'user_id', type: 'int', nullable: true })
  userId?: number | null;

  @CreateDateColumn({ name: 'entry_time', type: 'timestamptz' })
  entryTime!: Date;

  @Column({ name: 'exit_time', type: 'timestamptz', nullable: true })
  exitTime?: Date | null;

  @Column({
    name: 'fee_charged',
    type: 'decimal',
    precision: 12,
    scale: 2,
    nullable: true,
  })
  feeCharged?: string | null;

  // Alias tương thích ngược feeToBePaid
  get feeToBePaid(): number | null {
    return this.feeCharged ? Number(this.feeCharged) : null;
  }
  set feeToBePaid(val: number | null) {
    this.feeCharged = val != null ? String(val) : null;
  }

  @Column({
    name: 'status',
    type: 'varchar',
    default: CheckinStatus.CHECKED_IN,
  })
  status!: CheckinStatus;

  @Column({ name: 'entry_plate', type: 'varchar' })
  entryPlate!: string;

  @Column({ name: 'exit_plate', type: 'varchar', nullable: true })
  exitPlate?: string | null;

  @Column({ name: 'entry_image', type: 'text', nullable: true })
  entryImage?: string | null;

  @Column({ name: 'exit_image', type: 'text', nullable: true })
  exitImage?: string | null;

  @Column({ name: 'card_uid', type: 'varchar', nullable: true })
  cardUid?: string | null;

  // Mã tham chiếu QR SePay khi checkout khách vãng lai (đối soát với webhook SePay qua
  // confirmSepayPayment) - chỉ có giá trị khi status = AWAITING_PAYMENT.
  @Column({
    name: 'payment_reference_code',
    type: 'varchar',
    nullable: true,
    unique: true,
  })
  paymentReferenceCode?: string | null;

  @Column({
    name: 'checkout_payment_method',
    type: 'varchar',
    nullable: true,
  })
  checkoutPaymentMethod?: CheckoutPaymentMethod | null;

  @Column({ name: 'payment_transaction_id', type: 'int', nullable: true })
  paymentTransactionId?: number | null;

  @Column({ name: 'duration_minutes', type: 'int', nullable: true })
  durationMinutes?: number | null;

  // Phạt qua đêm đã cộng vào feeToBePaid (0/null = không qua đêm) - tách riêng để hiển thị
  @Column({
    name: 'overnight_penalty',
    type: 'decimal',
    precision: 12,
    scale: 2,
    nullable: true,
  })
  overnightPenalty?: string | null;

  @Column({
    name: 'reputation_discount',
    type: 'decimal',
    precision: 12,
    scale: 2,
    nullable: true,
  })
  reputationDiscount?: string | null;

  // Dòng bảng giá đã dùng để tính phí lúc ra. Số tiền vẫn chép vào các cột phí ở trên nên giá đổi
  // về sau không làm sai lượt cũ; null với lượt chưa ra hoặc lượt ra trước khi có cột này.
  @Column({ name: 'pricing_rule_id', type: 'int', nullable: true })
  pricingRuleId?: number | null;

  @Column({ name: 'entry_confirmed_at', type: 'timestamptz', nullable: true })
  entryConfirmedAt?: Date | null;

  // Ảnh minh chứng (khung hình gốc có khoanh mặt, data URI) lúc vào / lúc ra
  @Column({ name: 'entry_face_image', type: 'text', nullable: true })
  entryFaceImage?: string | null;

  @Column({ name: 'exit_face_image', type: 'text', nullable: true })
  exitFaceImage?: string | null;

  // Vector SFace 128 chiều lúc vào - lúc ra so cosine với vector mới để xác minh đúng người
  @Column({ name: 'face_embedding', type: 'real', array: true, nullable: true })
  faceEmbedding?: number[] | null;

  // Điểm cosine lúc ra (đã vượt ngưỡng thì mới tới bước thanh toán)
  @Column({ name: 'face_match_score', type: 'real', nullable: true })
  faceMatchScore?: number | null;

  // Lúc firmware báo barrier cổng ra đã đóng sau khi xe qua hết (HC-SR04) - đối xứng entryConfirmedAt
  @Column({ name: 'exit_confirmed_at', type: 'timestamptz', nullable: true })
  exitConfirmedAt?: Date | null;

  @ManyToOne(() => Vehicle, (vehicle) => vehicle.parkingSessions, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'vehicle_id' })
  vehicle?: Vehicle;

  @ManyToOne(() => ServicePackage, (pkg) => pkg.parkingSessions, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'package_id',
    foreignKeyConstraintName: PARKING_SESSION_SERVICE_PACKAGE_FK,
  })
  servicePackage?: ServicePackage;

  @ManyToOne(() => PricingRuleEntity, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({
    name: 'pricing_rule_id',
    foreignKeyConstraintName: PARKING_SESSION_PRICING_RULE_FK,
  })
  pricingRule?: PricingRuleEntity | null;
}
