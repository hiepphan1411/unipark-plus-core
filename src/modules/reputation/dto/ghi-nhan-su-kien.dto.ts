import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import {
  EVENT_TYPES_REQUIRING_NOTE,
  ReputationEventType,
} from '../util/reputation.constants';

// Tham số của ReputationService.ghiNhanSuKien - module khác gọi nội bộ
export class GhiNhanSuKienDto {
  @ApiProperty({ example: 12 })
  @IsInt()
  @IsPositive()
  userId!: number;

  @ApiProperty({ enum: ReputationEventType })
  @IsEnum(ReputationEventType)
  loaiSuKien!: ReputationEventType;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  cameraId?: string;

  @ApiPropertyOptional({ example: 'https://cdn.unipark.vn/violations/abc.jpg' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  anhMinhChung?: string;

  @ApiPropertyOptional({
    description: 'Bảo vệ/Admin xác nhận, bỏ trống nếu AI tự phát hiện',
  })
  @IsOptional()
  @IsInt()
  nguoiXuLy?: number;

  @ApiPropertyOptional({
    description: 'Bắt buộc với FRAUD_SUSPECTED và COMPLAINT_ACCEPTED',
  })
  @ValidateIf(
    (o: GhiNhanSuKienDto) =>
      EVENT_TYPES_REQUIRING_NOTE.includes(o.loaiSuKien) ||
      o.ghiChu !== undefined,
  )
  @IsString()
  @IsNotEmpty()
  ghiChu?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  khieuNaiId?: string;

  // Chỉ dùng cho COMPLAINT_ACCEPTED - điểm bù tính động, các loại khác lấy từ DIEM_ANH_HUONG
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  diemAnhHuong?: number;
}
