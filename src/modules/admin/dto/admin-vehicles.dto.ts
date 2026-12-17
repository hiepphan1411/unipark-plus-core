import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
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

/** Giấy tờ admin đã đối chiếu trước khi chuyển chủ - chỉ lưu loại giấy, không lưu số giấy. */
export enum VehicleOwnershipDocument {
  /** Giấy chứng nhận đăng ký xe (cà vẹt) đứng tên người nhận */
  VEHICLE_REGISTRATION = 'VEHICLE_REGISTRATION',
  /** Hợp đồng/giấy mua bán xe có chữ ký hai bên */
  SALE_CONTRACT = 'SALE_CONTRACT',
  OTHER = 'OTHER',
}

export class TransferVehicleDto {
  @ApiProperty({ example: 57, description: 'Tài khoản nhận xe' })
  @IsInt()
  @Min(1)
  toUserId!: number;

  @ApiProperty({ enum: VehicleOwnershipDocument })
  @IsEnum(VehicleOwnershipDocument)
  document!: VehicleOwnershipDocument;

  @ApiProperty({
    example: 'Đối chiếu cà vẹt bản gốc, chủ cũ đã bán xe tháng 11',
    description:
      'Cách đã xác minh - bắt buộc vì đây là thao tác đổi quyền lấy xe',
  })
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  note!: string;
}
