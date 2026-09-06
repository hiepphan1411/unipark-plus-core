import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsNumber, IsOptional, IsString } from 'class-validator';

// Cấu trúc payload thật của webhook SePay - xem https://docs.sepay.vn (mục Webhooks).
// Lưu ý: trường `referenceCode` dưới đây là mã tham chiếu SMS của NGÂN HÀNG (vd "FT23xxxxxx"),
// KHÔNG phải reference_code nội bộ của UniPark+ - mã của UniPark+ nằm trong `content` và phải
// được trích xuất bằng regex (xem util/reference-code.util.ts).
export class SepayWebhookPayloadDto {
  @ApiProperty({
    example: 92704,
    description: 'ID giao dịch trên SePay - dùng để chống xử lý trùng lặp.',
  })
  @IsInt()
  id!: number;

  @ApiProperty({
    example: 'Vietcombank',
    description: 'Tên ngân hàng phát sinh giao dịch.',
  })
  @IsString()
  gateway!: string;

  @ApiProperty({
    example: '2026-09-05 10:30:00',
    description: 'Thời điểm giao dịch (theo múi giờ ngân hàng).',
  })
  @IsString()
  transactionDate!: string;

  @ApiProperty({
    example: '0123456789',
    description: 'Số tài khoản ngân hàng nhận tiền (của UniPark+).',
  })
  @IsString()
  accountNumber!: string;

  @ApiPropertyOptional({
    example: null,
    nullable: true,
    description: 'Mã code thanh toán (nếu ngân hàng có cấu hình).',
  })
  @IsOptional()
  @IsString()
  code!: string | null;

  @ApiProperty({
    example: 'NGUYEN VAN A chuyen tien UP7K9QXZ2B',
    description:
      'Nội dung chuyển khoản - chứa reference_code nội bộ của UniPark+ (trích xuất bằng regex).',
  })
  @IsString()
  content!: string;

  @ApiProperty({
    enum: ['in', 'out'],
    example: 'in',
    description: '"in" = tiền vào, "out" = tiền ra (bị bỏ qua).',
  })
  @IsIn(['in', 'out'])
  transferType!: 'in' | 'out';

  @ApiProperty({ example: 50000, description: 'Số tiền giao dịch (VND).' })
  @IsNumber()
  transferAmount!: number;

  @ApiProperty({
    example: 19077000,
    description: 'Số dư lũy kế của tài khoản ngân hàng sau giao dịch.',
  })
  @IsNumber()
  accumulated!: number;

  @ApiPropertyOptional({
    example: null,
    nullable: true,
    description: 'Tài khoản ngân hàng phụ/định danh (nếu có).',
  })
  @IsOptional()
  @IsString()
  subAccount!: string | null;

  @ApiPropertyOptional({
    example: 'MBVCB.3278907146',
    nullable: true,
    description:
      'Mã tham chiếu SMS của ngân hàng - KHÔNG phải reference_code nội bộ của UniPark+.',
  })
  @IsOptional()
  @IsString()
  referenceCode!: string | null;

  @ApiPropertyOptional({
    example: 'Ngan hang ghi nhan giao dich',
    description: 'Mô tả bổ sung từ SePay.',
  })
  @IsOptional()
  @IsString()
  description?: string;
}
