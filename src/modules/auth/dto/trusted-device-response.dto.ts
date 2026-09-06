import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class TrustedDeviceResponseDto {
  @ApiProperty({ example: 1, description: 'ID thiết bị tin cậy.' })
  id!: number;

  @ApiPropertyOptional({
    example: 'Chrome trên Windows',
    description: 'Tên hiển thị của thiết bị, null nếu client không gửi kèm.',
    nullable: true,
  })
  deviceName!: string | null;

  @ApiProperty({
    example: '2026-09-05T10:30:00.000Z',
    description: 'Lần đăng nhập gần nhất từ thiết bị này.',
  })
  lastUsedAt!: Date;

  @ApiProperty({
    example: '2026-09-01T08:00:00.000Z',
    description: 'Thời điểm thiết bị được ghi nhận tin cậy.',
  })
  createdAt!: Date;
}
