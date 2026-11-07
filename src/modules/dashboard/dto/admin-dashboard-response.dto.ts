import { ApiProperty } from '@nestjs/swagger';

// Giá trị kỳ này + kỳ trước cùng độ dài để client tính % thay đổi
export class PeriodMetricDto {
  @ApiProperty({ example: 1250000 })
  value!: number;

  @ApiProperty({ example: 980000 })
  previous!: number;
}

export class AdminKpisDto {
  @ApiProperty({
    type: PeriodMetricDto,
    description: 'Doanh thu (phí gửi xe + gói) trong kỳ',
  })
  revenue!: PeriodMetricDto;

  @ApiProperty({
    type: PeriodMetricDto,
    description: 'Tiền hoàn gói SUCCESS trong kỳ; số dương',
  })
  refund!: PeriodMetricDto;

  @ApiProperty({
    type: PeriodMetricDto,
    description: 'Thu trước hoàn trừ tiền hoàn; có thể âm',
  })
  netRevenue!: PeriodMetricDto;

  @ApiProperty({ example: 350000 })
  revenueToday!: number;

  @ApiProperty({
    example: 9800000,
    description: 'Từ ngày 1 tháng này tới nay (giờ VN)',
  })
  revenueMonth!: number;

  @ApiProperty({ example: 500, description: 'Sức chứa trong Cài đặt' })
  totalSlots!: number;

  @ApiProperty({ example: 458 })
  slotsAvailable!: number;

  @ApiProperty({ type: PeriodMetricDto, description: 'Lượt xe vào trong kỳ' })
  entries!: PeriodMetricDto;

  @ApiProperty({ example: 42 })
  vehiclesParked!: number;

  @ApiProperty({
    type: PeriodMetricDto,
    description: 'Số vi phạm (mọi mức) trong kỳ',
  })
  violations!: PeriodMetricDto;

  @ApiProperty({ example: 3, description: 'Khiếu nại PENDING + ESCALATED' })
  openComplaints!: number;

  @ApiProperty({ example: 1240, description: 'SV/GV đang hoạt động' })
  members!: number;

  @ApiProperty({ example: 92.4 })
  avgReputation!: number;
}

export class RevenueDayDto {
  @ApiProperty({ example: '2026-09-26' })
  date!: string;

  @ApiProperty()
  parkingFee!: number;

  @ApiProperty()
  packagePurchase!: number;
  @ApiProperty() refund!: number;
  @ApiProperty() netRevenue!: number;
}

export class TrafficDayDto {
  @ApiProperty({ example: '2026-09-26' })
  date!: string;

  @ApiProperty()
  entries!: number;

  @ApiProperty()
  exits!: number;
}

export class ViolationDayDto {
  @ApiProperty({ example: '2026-09-26' })
  date!: string;

  @ApiProperty()
  minor!: number;

  @ApiProperty()
  moderate!: number;

  @ApiProperty()
  severe!: number;
}

export class ReputationBucketDto {
  @ApiProperty({ example: 'Xuất sắc' })
  label!: string;

  @ApiProperty({ example: 90, description: 'Ngưỡng dưới của nhóm' })
  min!: number;

  @ApiProperty()
  count!: number;
}

export class RoleCountDto {
  @ApiProperty({ example: 'student' })
  role!: string;

  @ApiProperty()
  count!: number;
}

export class LowReputationUserDto {
  @ApiProperty()
  id!: number;

  @ApiProperty({ type: String, nullable: true })
  fullName!: string | null;

  @ApiProperty()
  email!: string;

  @ApiProperty()
  role!: string;

  @ApiProperty()
  reputationPoint!: number;
}

export class AdminDashboardResponseDto {
  @ApiProperty({ example: 7, description: 'Số ngày của kỳ' })
  days!: number;

  @ApiProperty({ example: '2026-09-21' })
  from!: string;

  @ApiProperty({ example: '2026-09-27' })
  to!: string;

  @ApiProperty({ type: AdminKpisDto })
  kpis!: AdminKpisDto;

  @ApiProperty({ type: [RevenueDayDto] })
  revenueByDay!: RevenueDayDto[];

  @ApiProperty({ type: [TrafficDayDto] })
  trafficByDay!: TrafficDayDto[];

  @ApiProperty({ type: [ViolationDayDto] })
  violationsByDay!: ViolationDayDto[];

  @ApiProperty({ type: [ReputationBucketDto] })
  reputationDistribution!: ReputationBucketDto[];

  @ApiProperty({ type: [RoleCountDto] })
  usersByRole!: RoleCountDto[];

  @ApiProperty({ type: [LowReputationUserDto] })
  lowReputationUsers!: LowReputationUserDto[];
}
