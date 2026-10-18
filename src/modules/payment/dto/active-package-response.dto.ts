import { ApiProperty } from '@nestjs/swagger';

export class ActivePackageResponseDto {
  @ApiProperty({
    example: 10,
    description:
      'ID bản ghi user_packages (gói ĐÃ MUA) - dùng cho các endpoint hoàn tiền ' +
      '(/payment/packages/:userPackageId/refund-*), KHÔNG phải packageId bên dưới.',
  })
  userPackageId!: number;

  @ApiProperty({
    example: 1,
    description: 'ID gói dịch vụ (service_packages).',
  })
  packageId!: number;

  @ApiProperty({ example: 'Gói tháng Sinh viên' })
  name!: string;

  @ApiProperty({ example: '2026-09-01T08:00:00.000Z' })
  purchasedAt!: Date;

  @ApiProperty({
    example: '2026-10-01T08:00:00.000Z',
    description:
      'Hạn của gói còn hạn xa nhất - user được miễn phí gửi xe tới thời điểm này.',
  })
  expiresAt!: Date;

  @ApiProperty({
    example: 4,
    description: 'Số ngày còn lại, làm tròn lên (còn vài giờ vẫn tính 1 ngày).',
  })
  daysLeft!: number;

  @ApiProperty({
    example: 1,
    description:
      'Số gói đang còn hiệu lực cùng lúc (mua thêm tạo bản ghi mới, không gộp vào gói cũ).',
  })
  activeCount!: number;

  @ApiProperty({
    example: true,
    description:
      'Hết hạn thì tự mua lại gói này từ ví (tắt qua PATCH /payment/packages/me/auto-renew).',
  })
  autoRenew!: boolean;

  @ApiProperty({
    example: false,
    description: `true khi còn từ RENEW_WINDOW_DAYS ngày trở xuống - client chỉ hiện nút "Gia hạn" lúc này.`,
  })
  renewable!: boolean;
}
