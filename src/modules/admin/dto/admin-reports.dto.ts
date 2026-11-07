import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, Matches } from 'class-validator';
import { ISO_DATE_PATTERN, ReportGranularity } from '../util/admin.constants';

export class ReportQueryDto {
  @ApiProperty({ example: '2026-09-01' })
  @Matches(ISO_DATE_PATTERN)
  from!: string;

  @ApiProperty({ example: '2026-09-30' })
  @Matches(ISO_DATE_PATTERN)
  to!: string;

  @ApiPropertyOptional({
    enum: ReportGranularity,
    default: ReportGranularity.DAY,
  })
  @IsOptional()
  @IsEnum(ReportGranularity)
  granularity: ReportGranularity = ReportGranularity.DAY;
}

export class ReportResponseDto {
  @ApiProperty() from!: string;
  @ApiProperty() to!: string;
  @ApiProperty({ enum: ReportGranularity }) granularity!: ReportGranularity;

  @ApiProperty()
  totals!: {
    revenue: number;
    refund: number;
    netRevenue: number;
    topup: number;
    entries: number;
    exits: number;
    violations: number;
    uniqueVehicles: number;
    avgDurationMinutes: number;
  };

  @ApiProperty({
    description: 'Mỗi kỳ (ngày/tuần/tháng) - bucket là ngày bắt đầu kỳ',
  })
  revenue!: {
    bucket: string;
    parkingFee: number;
    packagePurchase: number;
    refund: number;
    netRevenue: number;
    topup: number;
  }[];

  @ApiProperty()
  violationsByType!: { type: string; count: number; points: number }[];

  @ApiProperty({
    description: 'Tổng lượt ra/vào theo giờ trong ngày (0-23) trên cả khoảng',
  })
  trafficByHour!: { hour: number; entries: number; exits: number }[];
}
