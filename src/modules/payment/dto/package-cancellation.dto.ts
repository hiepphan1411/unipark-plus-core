import { ApiProperty } from '@nestjs/swagger';
import { Matches } from 'class-validator';
import { RefundTier } from '../util/package-refund.util';
import { TransactionResponseDto } from './transaction-response.dto';

/** Một lần mua gói sẽ bị hủy và số tiền hoàn của riêng lần mua đó. */
export class PackageCancellationItemDto {
  @ApiProperty({
    example: 12,
    description: 'ID bản ghi user_packages (một lần mua).',
  })
  userPackageId!: number;

  @ApiProperty({ example: 'Gói tháng Sinh viên' })
  packageName!: string;

  @ApiProperty({
    example: '50000.00',
    description:
      'Số tiền thực trả lúc mua - căn cứ tính hoàn, không theo giá hiện tại.',
  })
  pricePaid!: string;

  @ApiProperty({ example: '2026-10-01T08:00:00.000Z' })
  purchasedAt!: Date;

  @ApiProperty({
    example: '2026-10-01T08:00:00.000Z',
    description:
      'Bắt đầu hiệu lực - gói mua nối tiếp bắt đầu sau hạn gói trước.',
  })
  startsAt!: Date;

  @ApiProperty({ example: '2026-10-31T08:00:00.000Z' })
  expiresAt!: Date;

  @ApiProperty({ example: 30, description: 'Tổng số ngày của gói.' })
  totalDays!: number;

  @ApiProperty({
    example: 21,
    description: 'Số ngày TRÒN chưa dùng tính tới lúc xem.',
  })
  remainingDays!: number;

  @ApiProperty({
    example: 3,
    description: 'Số lượt gửi xe kể từ khi gói có hiệu lực (0 = chưa dùng).',
  })
  sessionsUsed!: number;

  @ApiProperty({
    enum: RefundTier,
    example: RefundTier.PRORATED,
    description:
      'NOT_STARTED: gói nối tiếp chưa bắt đầu - hoàn 100%. FULL_WINDOW: hủy trong 24 giờ kể từ ' +
      'lúc mua và chưa gửi xe - hoàn 100%. PRORATED: hoàn theo ngày còn lại trừ phí hủy. NONE: ' +
      'còn dưới 1 ngày - không hoàn.',
  })
  tier!: RefundTier;

  @ApiProperty({
    example: '28000.00',
    description: 'Số tiền hoàn cho lần mua này.',
  })
  refundAmount!: string;
}

export class PackageCancellationQuoteDto {
  @ApiProperty({ type: [PackageCancellationItemDto] })
  items!: PackageCancellationItemDto[];

  @ApiProperty({
    example: '28000.00',
    description:
      'Tổng tiền sẽ hoàn về ví. Gửi lại đúng số này khi xác nhận hủy.',
  })
  totalRefund!: string;

  @ApiProperty({
    example: false,
    description:
      'Đang có xe trong bãi - hủy xong thì lượt này tính phí khi ra cổng.',
  })
  hasVehicleInLot!: boolean;

  @ApiProperty({
    example: 24,
    description: 'Khung giờ hoàn 100% kể từ lúc mua.',
  })
  fullRefundWindowHours!: number;

  @ApiProperty({
    example: 20,
    description: 'Phí hủy (%) khi hoàn theo ngày còn lại.',
  })
  cancellationFeePercent!: number;

  @ApiProperty({ example: '2026-10-10T08:00:00.000Z' })
  quotedAt!: Date;
}

export class CancelPackageDto {
  @ApiProperty({
    example: '28000.00',
    description:
      'Tổng tiền hoàn người dùng đã xem (totalRefund của bước xem trước). Backend tính lại trong ' +
      'transaction có khoá ví; lệch (vd vừa qua mốc 24 giờ, vừa gửi xe) thì từ chối với 409.',
  })
  @Matches(/^\d{1,13}(\.\d{1,2})?$/, {
    message: 'expectedRefund phải là số tiền hợp lệ',
  })
  expectedRefund!: string;
}

export class PackageCancellationResultDto {
  @ApiProperty({ example: '28000.00', description: 'Số tiền đã hoàn về ví.' })
  refundAmount!: string;

  @ApiProperty({ example: '178000.00', description: 'Số dư ví sau khi hoàn.' })
  balance!: string;

  @ApiProperty({ example: 1, description: 'Số lần mua gói đã bị hủy.' })
  cancelledCount!: number;

  @ApiProperty({
    type: TransactionResponseDto,
    description: 'Giao dịch REFUND vừa tạo.',
  })
  transaction!: TransactionResponseDto;
}
