import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ComplaintSource, ComplaintStatus } from '../util/reputation.constants';
import { ReputationEventResponseDto } from './reputation-event-response.dto';

export class ComplaintResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  suKienGocId!: string;

  @ApiProperty()
  lyDoKhieuNai!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  anhDinhKem!: string | null;

  @ApiProperty({ enum: ComplaintStatus })
  trangThai!: ComplaintStatus;

  @ApiPropertyOptional({ type: String, nullable: true })
  ketQua!: string | null;

  @ApiProperty()
  thoiGianGui!: Date;

  @ApiPropertyOptional({ type: Date, nullable: true })
  thoiGianXuLy!: Date | null;

  @ApiPropertyOptional({ type: ReputationEventResponseDto, nullable: true })
  suKienGoc!: ReputationEventResponseDto | null;
}

// Bản cho Bảo vệ/Admin - kèm người gửi, người xử lý, ảnh camera
export class StaffComplaintResponseDto extends ComplaintResponseDto {
  @ApiProperty({ enum: ComplaintSource })
  nguon!: ComplaintSource;

  @ApiProperty()
  userId!: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  hoTenNguoiDung!: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  nguoiXuLy!: number | null;
}

export class ComplaintListResponseDto {
  @ApiProperty({ type: [ComplaintResponseDto] })
  items!: ComplaintResponseDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;
}

export class StaffComplaintListResponseDto {
  @ApiProperty({ type: [StaffComplaintResponseDto] })
  items!: StaffComplaintResponseDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;
}
