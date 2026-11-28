import { ApiProperty } from '@nestjs/swagger';

export class GuardKpisDto {
  @ApiProperty({ example: 42 })
  vehiclesParked!: number;

  @ApiProperty({ example: 500 })
  totalSlots!: number;

  @ApiProperty({ example: 458 })
  slotsAvailable!: number;

  @ApiProperty({ example: 120 })
  entriesToday!: number;

  @ApiProperty({ example: 78 })
  exitsToday!: number;

  @ApiProperty({
    example: 3,
    description: 'Vi phạm/khiếu nại chờ bảo vệ xác nhận',
  })
  pendingReviews!: number;

  @ApiProperty({ example: 2, description: 'Xe khách vãng lai đang gửi trong bãi.' })
  walkInsParked!: number;
}

export class HourlyTrafficDto {
  @ApiProperty({ example: 7 })
  hour!: number;

  @ApiProperty()
  entries!: number;

  @ApiProperty()
  exits!: number;
}

export class RecentSessionDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: '59F1-12345' })
  plate!: string;

  @ApiProperty()
  entryTime!: Date;

  @ApiProperty({ type: Date, nullable: true })
  exitTime!: Date | null;

  @ApiProperty({ example: 'checked_in' })
  status!: string;
}

export class PendingReviewDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'SYSTEM_REVIEW' })
  source!: string;

  @ApiProperty({ type: String, nullable: true })
  userName!: string | null;

  @ApiProperty({ example: 'VIOLATION_MODERATE' })
  eventType!: string;

  @ApiProperty({ example: -7 })
  impactPoints!: number;

  @ApiProperty({ type: String, nullable: true })
  evidenceUrl!: string | null;

  @ApiProperty()
  submittedAt!: Date;
}

export class GuardDashboardResponseDto {
  @ApiProperty({ type: GuardKpisDto })
  kpis!: GuardKpisDto;

  @ApiProperty({
    type: [HourlyTrafficDto],
    description: '24 giờ hôm nay theo giờ Việt Nam',
  })
  hourlyTraffic!: HourlyTrafficDto[];

  @ApiProperty({ type: [RecentSessionDto] })
  recentSessions!: RecentSessionDto[];

  @ApiProperty({ type: [PendingReviewDto] })
  pendingReviews!: PendingReviewDto[];
}
