import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { VehicleType } from '../util/vehicle-checkin.constants';

/** Chủ xe tự khai báo phương tiện của mình (bước 3 của đăng ký, hoặc màn Xe của tôi). */
export class RegisterMyVehicleDto {
  @ApiProperty({
    example: '59F1-987.65',
    description: 'Biển số xe, khớp với giấy đăng ký xe.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  plate!: string;

  @ApiPropertyOptional({ enum: VehicleType, example: VehicleType.MOTORBIKE })
  @IsOptional()
  @IsEnum(VehicleType)
  vehicleType?: VehicleType;

  @ApiPropertyOptional({
    example: 'Honda Future 125',
    description: 'Tên/nhãn hiệu xe để chủ xe dễ phân biệt khi có nhiều xe.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  brandName?: string;

  @ApiPropertyOptional({
    example: true,
    description: 'Đặt làm xe mặc định. Xe đầu tiên luôn tự động là xe mặc định.',
  })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class VehicleResponseDto {
  @ApiProperty({ example: 12 })
  id!: number;

  @ApiProperty({ example: '59F1-987.65' })
  plate!: string;

  @ApiPropertyOptional({
    enum: VehicleType,
    example: VehicleType.MOTORBIKE,
    nullable: true,
  })
  vehicleType!: string | null;

  @ApiPropertyOptional({ example: 'Honda Future 125', nullable: true })
  brandName!: string | null;

  @ApiProperty({ example: true })
  isDefault!: boolean;

  @ApiProperty({ example: '2026-09-12T08:00:00.000Z' })
  createdAt!: Date;
}
