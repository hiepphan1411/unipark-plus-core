import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  PaymentMethod,
  TransactionStatus,
  TransactionType,
} from '../util/payment.constants';

export class TransactionResponseDto {
  @ApiProperty({ example: 1, description: 'ID giao dịch.' })
  id!: number;

  @ApiProperty({
    example: 1,
    type: Number,
    nullable: true,
    description:
      'ID ví; null với phí gửi xe khách vãng lai chuyển khoản trực tiếp.',
  })
  walletId!: number | null;

  @ApiProperty({
    example: '50000.00',
    description:
      'Số tiền giao dịch (VND, dạng chuỗi decimal để không mất độ chính xác).',
  })
  amount!: string;

  @ApiProperty({
    enum: TransactionType,
    example: TransactionType.TOPUP,
    description: 'Loại giao dịch.',
  })
  type!: TransactionType;

  @ApiProperty({
    enum: TransactionStatus,
    example: TransactionStatus.SUCCESS,
    description: 'Trạng thái giao dịch.',
  })
  status!: TransactionStatus;

  @ApiProperty({
    example: 'UP7K9QXZ2B',
    nullable: true,
    description:
      'Mã tham chiếu chuyển khoản của yêu cầu nạp ví hoặc thanh toán phí gửi xe.',
  })
  referenceCode!: string | null;

  @ApiPropertyOptional({
    example: 92704,
    nullable: true,
    description: 'ID giao dịch SePay (dùng chống trùng webhook).',
  })
  sepayTransactionId?: number | null;

  @ApiPropertyOptional({
    description: 'Payload gốc từ SePay webhook.',
    nullable: true,
  })
  sepayRawPayload?: Record<string, unknown> | null;

  @ApiPropertyOptional({
    example: 1,
    nullable: true,
    description: 'ID người dùng liên quan (nếu có).',
  })
  userId?: number | null;

  @ApiPropertyOptional({
    enum: PaymentMethod,
    example: PaymentMethod.WALLET,
    nullable: true,
    description: 'Phương thức thanh toán.',
  })
  method?: PaymentMethod | null;

  @ApiProperty({
    example: '2026-09-05T10:30:00.000Z',
    description: 'Thời điểm tạo giao dịch.',
  })
  createdAt!: Date;
}

export class PaginatedTransactionsResponseDto {
  @ApiProperty({
    type: [TransactionResponseDto],
    description: 'Danh sách giao dịch trong trang hiện tại.',
  })
  items!: TransactionResponseDto[];

  @ApiProperty({
    example: 42,
    description: 'Tổng số giao dịch (toàn bộ các trang).',
  })
  total!: number;

  @ApiProperty({ example: 1, description: 'Trang hiện tại (bắt đầu từ 1).' })
  page!: number;

  @ApiProperty({ example: 20, description: 'Số bản ghi mỗi trang.' })
  limit!: number;
}
