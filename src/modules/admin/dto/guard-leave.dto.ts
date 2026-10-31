import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { GuardLeaveStatus, ISO_DATE_PATTERN } from '../util/admin.constants';

export const LEAVE_REVIEW_STATUSES = [
  GuardLeaveStatus.APPROVED,
  GuardLeaveStatus.REJECTED,
  GuardLeaveStatus.CANCELLED,
] as const;

export type LeaveReviewStatus = (typeof LEAVE_REVIEW_STATUSES)[number];

export class CreateGuardLeaveDto {
  @ApiProperty({ example: '2026-11-04' })
  @Matches(ISO_DATE_PATTERN)
  fromDate!: string;

  @ApiProperty({ example: '2026-11-05', description: 'Tối đa 14 ngày' })
  @Matches(ISO_DATE_PATTERN)
  toDate!: string;

  @ApiProperty({ example: 'Việc gia đình' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason!: string;
}

export class ListGuardLeavesQueryDto {
  @ApiPropertyOptional({ enum: GuardLeaveStatus })
  @IsOptional()
  @IsEnum(GuardLeaveStatus)
  status?: GuardLeaveStatus;

  @ApiPropertyOptional({ example: '2026-11-02' })
  @IsOptional()
  @Matches(ISO_DATE_PATTERN)
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-08' })
  @IsOptional()
  @Matches(ISO_DATE_PATTERN)
  to?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  guardId?: number;
}

export class ReviewGuardLeaveDto {
  @ApiProperty({
    enum: LEAVE_REVIEW_STATUSES,
    description:
      'APPROVED/REJECTED cho đơn đang chờ, CANCELLED để thu hồi đơn đã duyệt',
  })
  @IsIn(LEAVE_REVIEW_STATUSES)
  status!: LeaveReviewStatus;

  @ApiPropertyOptional({ example: 'Đã sắp xếp người thay' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class GuardLeaveDto {
  @ApiProperty() id!: string;
  @ApiProperty() guard!: { id: number; fullName: string | null; email: string };
  @ApiProperty({ example: '2026-11-04' }) fromDate!: string;
  @ApiProperty({ example: '2026-11-05' }) toDate!: string;
  @ApiProperty() reason!: string;
  @ApiProperty({ enum: GuardLeaveStatus }) status!: GuardLeaveStatus;
  @ApiProperty({ type: String, nullable: true }) reviewNote!: string | null;
  @ApiProperty({ type: String, nullable: true }) reviewedAt!: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty({
    description: 'Số ca chưa bắt đầu trong thời gian nghỉ, sẽ bị gỡ khi duyệt',
  })
  conflictingShifts!: number;
}

export class GuardLeavePendingCountDto {
  @ApiProperty() count!: number;
}

export class GuardLeaveReviewResultDto {
  @ApiProperty({ type: GuardLeaveDto }) leave!: GuardLeaveDto;
  @ApiProperty({ description: 'Số ca đã gỡ khi duyệt' }) removedShifts!: number;
}
