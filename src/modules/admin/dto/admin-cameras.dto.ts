import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { CameraType } from '../../vehicle-checkin/util/vehicle-checkin.constants';

export class CreateCameraDto {
  @ApiProperty({ example: 'CAM-IN-01' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  cameraCode!: string;

  @ApiProperty({
    enum: CameraType,
    description:
      'Vai trò: cổng vào / cổng ra (đọc biển số) / giám sát / khuôn mặt (khách vãng lai)',
  })
  @IsEnum(CameraType)
  type!: CameraType;

  @ApiPropertyOptional({ example: 'GATE-A' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  gateId?: string;

  @ApiPropertyOptional({
    example: 'http://192.168.1.101/capture',
    description: 'URL chụp ảnh của camera',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  ipCamera?: string;

  @ApiPropertyOptional({
    example: 'http://192.168.1.50:81/stream',
    description:
      'URL MJPEG xem trực tiếp - dùng cho camera khuôn mặt (màn Khách vãng lai hiện hình trực tiếp)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  streamUrl?: string;

  @ApiPropertyOptional({
    example: 'esp32-E4A8F0',
    description:
      'Tên thiết bị khi bắt Mobile Hotspot của laptop, dùng để quét lại IP. Gửi chuỗi rỗng để xóa',
  })
  @IsOptional()
  @IsString()
  @MaxLength(63)
  deviceName?: string;

  @ApiPropertyOptional({
    example: 15,
    description: 'Ngưỡng góc lệch (độ) để coi là đậu lệch',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(90)
  angleThreshold?: number;

  @ApiPropertyOptional({
    example: [
      [0.1, 0.2],
      [0.9, 0.2],
      [0.9, 0.95],
      [0.1, 0.95],
    ],
    description:
      'Đa giác ROI, toạ độ chuẩn hóa 0-1 theo khung ảnh (3-20 điểm). [] để xóa ROI',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(0)
  @ArrayMaxSize(20)
  roi?: [number, number][];
}

export class UpdateCameraDto extends PartialType(CreateCameraDto) {}

export class AdminCameraDto {
  @ApiProperty() id!: string;
  @ApiProperty() cameraCode!: string;
  @ApiProperty({ enum: CameraType }) type!: CameraType;
  @ApiProperty({ type: String, nullable: true }) gateId!: string | null;
  @ApiProperty({ type: String, nullable: true }) ipCamera!: string | null;
  @ApiProperty({ type: String, nullable: true }) streamUrl!: string | null;
  @ApiProperty({ type: String, nullable: true }) deviceName!: string | null;
  @ApiProperty({ type: Number, nullable: true }) angleThreshold!: number | null;
  @ApiProperty({ description: 'Đa giác ROI chuẩn hóa 0-1, [] = chưa vẽ' })
  roi!: [number, number][];
  @ApiProperty({ description: 'Số vi phạm camera này đã ghi nhận' })
  violationCount!: number;
  @ApiProperty() createdAt!: Date;
  @ApiProperty() updatedAt!: Date;
}

export enum CameraScanStatus {
  UPDATED = 'UPDATED',
  UNCHANGED = 'UNCHANGED',
  NOT_FOUND = 'NOT_FOUND',
}

export class ScannedDeviceDto {
  @ApiProperty({ example: 'esp32-E4A8F0' }) name!: string;
  @ApiProperty({ example: '192.168.137.174' }) ip!: string;
}

export class CameraScanItemDto {
  @ApiProperty() cameraId!: string;
  @ApiProperty() cameraCode!: string;
  @ApiProperty() deviceName!: string;
  @ApiProperty({
    enum: CameraScanStatus,
    description: 'NOT_FOUND = thiết bị chưa bắt hotspot, giữ nguyên IP cũ',
  })
  status!: CameraScanStatus;
  @ApiProperty({ type: String, nullable: true }) ip!: string | null;
}

export class CameraScanResultDto {
  @ApiProperty({
    type: [CameraScanItemDto],
    description: 'Chỉ gồm camera đã khai tên thiết bị',
  })
  cameras!: CameraScanItemDto[];
  @ApiProperty({
    type: [ScannedDeviceDto],
    description: 'Mọi board ESP đang bắt hotspot, kể cả chưa gán camera',
  })
  devices!: ScannedDeviceDto[];
}
