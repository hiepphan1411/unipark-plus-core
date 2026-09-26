import { ApiProperty } from '@nestjs/swagger';
import { ReputationStatusLabel } from '../util/reputation.constants';
import { AdminReputationEventListResponseDto } from './reputation-event-response.dto';

export class ViolationCountDto {
  @ApiProperty({ example: 1 })
  mucNhe!: number;

  @ApiProperty({ example: 0 })
  mucTrungBinh!: number;

  @ApiProperty({ example: 0 })
  mucNghiemTrong!: number;
}

export class ReputationSummaryResponseDto {
  @ApiProperty({ example: 93 })
  diemUyTin!: number;

  @ApiProperty({
    enum: ReputationStatusLabel,
    example: ReputationStatusLabel.XUAT_SAC,
  })
  nhanTinhTrang!: ReputationStatusLabel;

  @ApiProperty({ example: 30 })
  soNgayThongKe!: number;

  @ApiProperty({ type: ViolationCountDto })
  viPham!: ViolationCountDto;
}

export class AdminUserScoreResponseDto extends ReputationSummaryResponseDto {
  @ApiProperty()
  userId!: number;

  @ApiProperty({ type: String, nullable: true })
  hoTen!: string | null;

  @ApiProperty()
  email!: string;

  @ApiProperty({ type: AdminReputationEventListResponseDto })
  lichSu!: AdminReputationEventListResponseDto;
}
