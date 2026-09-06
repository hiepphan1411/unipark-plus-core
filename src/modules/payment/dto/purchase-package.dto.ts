import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsPositive } from 'class-validator';

export class PurchasePackageDto {
  @ApiProperty({
    example: 1,
    description: 'ID gói dịch vụ muốn mua (lấy từ bảng service_packages).',
  })
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  packageId!: number;
}
