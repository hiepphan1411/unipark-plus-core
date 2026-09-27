import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { AdminPageQueryDto } from './admin-common.dto';
import { VehicleType } from '../../vehicle-checkin/util/vehicle-checkin.constants';

export class ListVehiclesQueryDto extends AdminPageQueryDto {
  @ApiPropertyOptional({ enum: VehicleType })
  @IsOptional()
  @IsEnum(VehicleType)
  vehicleType?: VehicleType;
}

export class UpdateVehicleDto {
  @ApiPropertyOptional({ example: '59F1-12345' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  plate?: string;

  @ApiPropertyOptional({ enum: VehicleType })
  @IsOptional()
  @IsEnum(VehicleType)
  vehicleType?: VehicleType;

  @ApiPropertyOptional({ example: 'Honda Vision' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  brandName?: string;
}

export class AdminVehicleItemDto {
  @ApiProperty() id!: number;
  @ApiProperty() plate!: string;
  @ApiProperty({ type: String, nullable: true }) vehicleType!: string | null;
  @ApiProperty({ type: String, nullable: true }) brandName!: string | null;
  @ApiProperty() isDefault!: boolean;
  @ApiProperty() inLot!: boolean;
  @ApiProperty({ type: Object, nullable: true })
  owner!: {
    id: number;
    fullName: string | null;
    email: string;
    role: string;
  } | null;
  @ApiProperty() createdAt!: Date;
}
