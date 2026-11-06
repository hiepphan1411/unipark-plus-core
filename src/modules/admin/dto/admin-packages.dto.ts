import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { PackageTargetRole } from '../../payment/util/payment.constants';

export class CreatePackageDto {
  @ApiProperty({ example: 'Gói tháng Sinh viên' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @ApiProperty({
    example: 50000,
    description: 'Giá (VND); tối đa theo MAX_SERVICE_PACKAGE_PRICE',
  })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 0 })
  @Min(0)
  price!: number;

  @ApiProperty({
    example: 30,
    description:
      'Số ngày hiệu lực; tối đa theo MAX_SERVICE_PACKAGE_DURATION_DAYS',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  durationDays!: number;

  @ApiProperty({ enum: PackageTargetRole, default: PackageTargetRole.ALL })
  @IsEnum(PackageTargetRole)
  targetRole!: PackageTargetRole;

  @ApiPropertyOptional({ example: 'Gửi không giới hạn lượt trong 30 ngày' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({
    default: true,
    description: 'false = ẩn, không mở bán',
  })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdatePackageDto extends PartialType(CreatePackageDto) {}

export class SetPackageVisibilityDto {
  @ApiProperty({ example: false })
  @IsBoolean()
  isActive!: boolean;
}

export class AdminPackageDto {
  @ApiProperty() id!: number;
  @ApiProperty() name!: string;
  @ApiProperty({ example: '50000.00' }) price!: string;
  @ApiProperty() durationDays!: number;
  @ApiProperty({ enum: PackageTargetRole }) targetRole!: PackageTargetRole;
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty() isActive!: boolean;
  @ApiProperty({
    description: 'Số lượt gửi xe đã dùng gói - > 0 thì chỉ ẩn được, không xóa',
  })
  usageCount!: number;
  @ApiProperty({
    description: 'Tổng lượt mua, gồm cả bản mua đã hết hạn, hủy hoặc hoàn tiền',
  })
  purchaseCount!: number;
  @ApiProperty({
    description:
      'Chỉ true khi chưa có lịch sử mua và chưa có lượt gửi xe tham chiếu',
  })
  canDelete!: boolean;
  @ApiProperty() createdAt!: Date;
  @ApiProperty() updatedAt!: Date;
}
