import { ApiProperty } from '@nestjs/swagger';

export class WalletResponseDto {
  @ApiProperty({
    example: '150000.00',
    description:
      'Số dư ví hiện tại (VND, dạng chuỗi decimal để không mất độ chính xác).',
  })
  balance!: string;

  @ApiProperty({
    example: '2026-09-05T10:30:00.000Z',
    description: 'Lần cập nhật số dư gần nhất.',
  })
  updatedAt!: Date;
}
