import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ReputationEventType } from '../util/reputation.constants';

// Bản cho SV/GV - không lộ cameraId, nguoiXuLy
export class ReputationEventResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ReputationEventType })
  loaiSuKien!: ReputationEventType;

  @ApiProperty({ example: 'Vi phạm mức 2 (trung bình)' })
  nhanSuKien!: string;

  @ApiProperty({ example: -7 })
  diemAnhHuong!: number;

  @ApiProperty({ example: 100 })
  diemTruocKhi!: number;

  @ApiProperty({ example: 93 })
  diemSauKhi!: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  anhMinhChung!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  ghiChu!: string | null;

  @ApiProperty()
  thoiGian!: Date;
}

export class AdminReputationEventResponseDto extends ReputationEventResponseDto {
  @ApiProperty()
  userId!: number;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  cameraId!: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  nguoiXuLy!: number | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  khieuNaiId!: string | null;
}

export class ReputationEventListResponseDto {
  @ApiProperty({ type: [ReputationEventResponseDto] })
  items!: ReputationEventResponseDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;
}

export class AdminReputationEventListResponseDto {
  @ApiProperty({ type: [AdminReputationEventResponseDto] })
  items!: AdminReputationEventResponseDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;
}
