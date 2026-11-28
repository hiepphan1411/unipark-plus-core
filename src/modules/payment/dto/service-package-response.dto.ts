import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PackageTargetRole } from '../util/payment.constants';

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

  @ApiProperty({ enum: PackageTargetRole, example: PackageTargetRole.STUDENT })
  targetRole!: PackageTargetRole;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({
    example: 10,
    description: 'Phần trăm giảm theo hạng uy tín của người đang xem.',
  })
  discountPercent?: number;

  @ApiPropertyOptional({
    example: '45000.00',
    description: 'Giá phải trả sau khi giảm theo hạng uy tín.',
  })
  finalPrice?: string;
}
