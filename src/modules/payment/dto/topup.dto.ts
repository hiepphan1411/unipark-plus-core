import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';

export class TopupDto {
  @ApiProperty({
    example: 50000,
    description:
      'Số tiền nguyên dương muốn nạp (VND). Hạn mức được kiểm tra theo MIN_TOPUP_AMOUNT và MAX_TOPUP_AMOUNT trong tham số hệ thống.',
    minimum: 1,
  })
  @IsInt()
  @Min(1)
  amount!: number;
}

export class TopupResponseDto {
  @ApiProperty({
    example: 'UP7K9QXZ2B',
    description:
      'Mã tham chiếu duy nhất - dùng làm nội dung chuyển khoản để đối soát webhook SePay.',
  })
  referenceCode!: string;

  @ApiProperty({
    example: 50000,
    description: 'Số tiền cần chuyển khoản (VND).',
  })
  amount!: number;

  @ApiProperty({
    example: '0123456789',
    description: 'Số tài khoản ngân hàng nhận tiền.',
  })
  bankAccountNumber!: string;

  @ApiProperty({
    example: 'UNIPARK PLUS',
    description: 'Tên chủ tài khoản ngân hàng nhận tiền.',
  })
  bankAccountName!: string;

  @ApiProperty({
    example: '970422',
    description: 'Mã BIN ngân hàng theo chuẩn NAPAS.',
  })
  bankBin!: string;

  @ApiProperty({
    example: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA...',
    description:
      'Ảnh mã VietQR dạng data URL (base64 PNG), gắn trực tiếp vào thẻ <img>.',
  })
  qrCode!: string;
}
