import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString } from 'class-validator';
import {
  CheckinStatus,
  CheckoutPaymentMethod,
} from '../util/vehicle-checkin.constants';

export class CreateParkingSessionDto {
  @ApiPropertyOptional({
    example: 1,
    description:
      'ID chủ xe (nếu đã đăng nhập/đã biết) - bỏ trống nếu xe vãng lai/chưa xác định.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  userId?: number;

  @IsOptional()
  @IsString()
  packageId?: string;
}

export class ParkingSessionResponseDto {
  @ApiProperty({
    example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
    description: 'ID phiên gửi xe.',
  })
  id!: string | number;

  @ApiPropertyOptional({ example: null, nullable: true })
  userId!: number | null;

  @ApiProperty({
    example: 1,
    description: 'ID xe (tự tạo nếu biển số chưa từng ghi nhận).',
  })
  vehicleId!: number;

  @ApiPropertyOptional({
    example: null,
    nullable: true,
    description: 'ID gói dịch vụ đã đăng ký (nếu có).',
  })
  packageId?: string | null;

  @ApiProperty({ example: '2026-09-05T10:30:00.000Z' })
  entryTime!: Date;

  @ApiPropertyOptional({ example: null, nullable: true })
  exitTime!: Date | null;

  @ApiProperty({
    example: '51H-123.45',
    description: 'Biển số nhận diện lúc vào.',
  })
  entryPlate!: string;

  @ApiPropertyOptional({ example: null, nullable: true })
  exitPlate!: string | null;

  @ApiPropertyOptional({
    example: null,
    nullable: true,
    description:
      'Ảnh xe lúc vào đã được AI service khoanh vùng (annotated), dạng base64/URL.',
  })
  entryImage!: string | null;

  @ApiPropertyOptional({ example: null, nullable: true })
  exitImage!: string | null;

  @ApiProperty({ enum: CheckinStatus, example: CheckinStatus.CHECKED_IN })
  status!: CheckinStatus;

  @ApiPropertyOptional({
    example: null,
    nullable: true,
    description: 'Phí gửi xe cần thu (tính lúc checkout).',
  })
  feeToBePaid!: number | null;
  feeCharged?: string | null;

  @ApiPropertyOptional({
    enum: CheckoutPaymentMethod,
    nullable: true,
    description:
      'Cách xử lý thanh toán khi checkout: gói, trừ ví, ghi nợ, hoặc chờ SePay.',
  })
  checkoutPaymentMethod?: CheckoutPaymentMethod | null;

  @ApiPropertyOptional({
    example: 123,
    nullable: true,
    description:
      'ID giao dịch ví liên quan, có giá trị với WALLET_DEDUCTED/WALLET_DEBT.',
  })
  paymentTransactionId?: number | null;

  @ApiPropertyOptional({
    example: 192,
    nullable: true,
    description:
      'Tổng thời gian gửi xe theo phút. Phiên đang gửi xe có thể null.',
  })
  durationMinutes?: number | null;

  @ApiPropertyOptional({
    example: 15000,
    nullable: true,
    description:
      'Phạt xe còn trong bãi lúc 0h, đã cộng vào feeToBePaid. null/0 = không qua đêm.',
  })
  overnightPenalty?: number | null;

  @ApiPropertyOptional({
    example: 600,
    nullable: true,
    description: 'Số tiền phí lượt được giảm nhờ hạng uy tín.',
  })
  reputationDiscount?: number | null;

  @ApiPropertyOptional({
    example: 4000,
    description:
      'Chỉ có ở GET /sessions/current: phí tạm tính nếu lấy xe ngay bây giờ (0 khi có gói tháng). ' +
      'Phí thật chốt lúc checkout ở feeToBePaid.',
  })
  estimatedFee?: number;

  @ApiPropertyOptional({
    example: false,
    description:
      'Chỉ có ở GET /sessions/current: true khi user đang có gói tháng còn hiệu lực (miễn phí lượt này).',
  })
  coveredByPackage?: boolean;
}

export { ParkingSessionResponseDto as CheckinSessionResponseDto };
