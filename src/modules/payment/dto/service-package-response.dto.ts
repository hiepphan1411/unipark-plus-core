import { ApiProperty } from '@nestjs/swagger';

export class ServicePackageResponseDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: 'Gói tháng Sinh viên' })
  name!: string;

  @ApiProperty({
    example: '50000.00',
    description: 'Giá gói (VND, chuỗi decimal để không mất độ chính xác).',
  })
  price!: string;

  @ApiProperty({ example: 30, description: 'Số ngày hiệu lực của gói.' })
  durationDays!: number;
}
