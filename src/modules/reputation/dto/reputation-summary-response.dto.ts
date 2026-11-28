import { ApiProperty } from '@nestjs/swagger';
import {
  ReputationStatusLabel,
  ReputationTier,
} from '../util/reputation.constants';
import { AdminReputationEventListResponseDto } from './reputation-event-response.dto';

export class ViolationCountDto {
  @ApiProperty({ example: 1 })
  mucNhe!: number;

  @ApiProperty({ example: 0 })
  mucTrungBinh!: number;

  @ApiProperty({ example: 0 })
  mucNghiemTrong!: number;
}

export class ReputationBenefitsDto {
  @ApiProperty({ example: 20, description: 'Phần trăm giảm phí mỗi lượt gửi.' })
  giamPhiLuot!: number;

  @ApiProperty({
    example: 10,
    description: 'Phần trăm giảm giá khi mua gói tháng.',
  })
  giamGiaGoi!: number;

  @ApiProperty({
    example: 50000,
    description: 'Hạn mức ghi nợ khi ví không đủ (đồng).',
  })
  hanMucNo!: number;

  @ApiProperty({
    example: false,
    description:
      'Hạng Hạn chế: thẻ/điện thoại không tự mở cổng, bảo vệ xác nhận tay.',
  })
  canBaoVeXacNhan!: boolean;
}

export class ReputationSummaryResponseDto {
  @ApiProperty({ example: 93 })
  diemUyTin!: number;

  @ApiProperty({
    enum: ReputationStatusLabel,
    example: ReputationStatusLabel.XUAT_SAC,
  })
  nhanTinhTrang!: ReputationStatusLabel;

  @ApiProperty({ enum: ReputationTier, example: ReputationTier.EXCELLENT })
  hang!: ReputationTier;

  @ApiProperty({ type: ReputationBenefitsDto })
  quyenLoi!: ReputationBenefitsDto;

  @ApiProperty({ example: 100 })
  diemToiDa!: number;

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
