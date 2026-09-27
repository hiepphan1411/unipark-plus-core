import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import type { FlowTraceLevel, ParkingFlowStep } from '../util/flow-trace';

// ============================================================
// Trang "Test luồng gửi xe" của web (chỉ ADMIN, bị chặn ở production).
// ============================================================

export class DevCheckinDto {
  @ApiProperty({ example: 42, description: 'Tài khoản test gửi xe.' })
  @Type(() => Number)
  @IsInt()
  userId!: number;

  @ApiProperty({
    example: 'run-1a2b3c',
    description:
      'Do client sinh - để lọc sự kiện tiến trình trên WebSocket /ws/dev-flow.',
  })
  @IsString()
  runId!: string;

  @ApiPropertyOptional({
    example: '2026-09-27T20:00:00+07:00',
    description: 'Giờ vào giả lập - bỏ trống = bây giờ.',
  })
  @IsOptional()
  @IsDateString()
  entryTime?: string;
}

export class DevCheckoutDto {
  @ApiProperty({ example: 42 })
  @Type(() => Number)
  @IsInt()
  userId!: number;

  @ApiProperty({ example: 'run-4d5e6f' })
  @IsString()
  runId!: string;

  @ApiProperty({
    example: '2026-09-28T07:00:00+07:00',
    description: 'Giờ ra giả lập để test tính phí (qua 0h = phạt qua đêm).',
  })
  @IsDateString()
  exitTime!: string;
}

export class DevSetWalletDto {
  @ApiProperty({ example: 100000, description: 'Số dư mới (VND).' })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100_000_000)
  balance!: number;
}

export type DevFlowStepStatus =
  'running' | 'success' | 'warn' | 'error' | 'skipped';

/** 1 sự kiện gửi qua WebSocket và cũng được trả lại đầy đủ trong response khi chạy xong. */
export type DevFlowEvent =
  | {
      runId: string;
      kind: 'step';
      step: ParkingFlowStep;
      status: DevFlowStepStatus;
      message: string;
      at: string;
    }
  | {
      runId: string;
      kind: 'log';
      level: FlowTraceLevel;
      step: ParkingFlowStep | null;
      message: string;
      at: string;
      data?: Record<string, unknown>;
    };
