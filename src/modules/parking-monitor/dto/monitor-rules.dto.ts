import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, Max, Min } from 'class-validator';

// Mọi trường đều tuỳ chọn: chỉ trường nào khai mới ghi đè mặc định (hệ thống → nhà xe → vùng)
export class MonitorRulesDto {
  @ApiPropertyOptional({ example: 15, description: 'Góc lệch cho phép (độ)' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(80)
  angleToleranceDeg?: number;

  @ApiPropertyOptional({
    example: 0.35,
    description: 'Lệch ngang cho phép (tỉ lệ nửa bề rộng ô)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.05)
  @Max(2)
  lateralTolerance?: number;

  @ApiPropertyOptional({
    example: 0.2,
    description: 'Tỉ lệ vết xe được phép tràn ngoài ô',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  @Max(1)
  outsideTolerance?: number;

  @ApiPropertyOptional({
    example: 1.6,
    description: 'PDI lớn hơn mốc này là mức 2',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(10)
  pdiLevel2?: number;

  @ApiPropertyOptional({
    example: 2.5,
    description: 'PDI lớn hơn mốc này là mức 3',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(20)
  pdiLevel3?: number;

  @ApiPropertyOptional({
    example: 0.4,
    description: 'Chiếm ô kề quá tỉ lệ này = chiếm 2 ô',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.05)
  @Max(1)
  twoSlotRatio?: number;

  @ApiPropertyOptional({
    example: 0.15,
    description: 'Tỉ lệ vết xe nằm ở lối đi coi là lấn lối đi',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  @Max(1)
  aisleTolerance?: number;

  @ApiPropertyOptional({
    example: 60,
    description: 'Xe đứng yên bao lâu (giây) mới bắt đầu xét',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(3600)
  settleSeconds?: number;

  @ApiPropertyOptional({
    example: 4,
    description: 'Số mẫu lệch tối thiểu (m) trong n mẫu gần nhất',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  confirmM?: number;

  @ApiPropertyOptional({ example: 6 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  confirmN?: number;

  @ApiPropertyOptional({
    example: 0.9,
    description: 'Độ nhất quán góc tối thiểu (0..1)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  minResultant?: number;

  @ApiPropertyOptional({
    example: 300,
    description: 'Thời gian ân hạn để tự chỉnh xe (giây)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(7200)
  graceSeconds?: number;

  @ApiPropertyOptional({
    example: 60,
    description: 'Nhắc lần 2 trước hạn bao nhiêu giây',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(3600)
  reminderBeforeSeconds?: number;

  @ApiPropertyOptional({
    example: 10,
    description: 'Chu kỳ chụp bình thường (giây)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2)
  @Max(600)
  sampleIntervalSeconds?: number;

  @ApiPropertyOptional({
    example: 5,
    description: 'Chu kỳ chụp khi có xe đang bị cảnh báo',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2)
  @Max(600)
  fastIntervalSeconds?: number;

  @ApiPropertyOptional({
    example: 60,
    description: 'Chu kỳ chụp khi vùng yên tĩnh',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(5)
  @Max(3600)
  idleIntervalSeconds?: number;

  @ApiPropertyOptional({
    example: 0.75,
    description: 'Điểm định danh tối thiểu để tự cảnh báo chủ xe',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  identifyMinScore?: number;

  @ApiPropertyOptional({
    example: 0.15,
    description: 'Cách biệt tối thiểu với ứng viên thứ 2',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  identifyMargin?: number;

  @ApiPropertyOptional({
    example: 0.25,
    description: 'Xe bên lấn ô quá tỉ lệ này thì xe sau được coi là bị ép',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  forcedOverlap?: number;

  @ApiPropertyOptional({
    example: 8,
    description: 'Camera dịch quá số pixel này thì báo xê dịch',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(200)
  driftShiftPx?: number;

  @ApiPropertyOptional({
    example: 30,
    description: 'Kiểm tra xê dịch mỗi bao nhiêu phút',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1440)
  driftCheckMinutes?: number;

  @ApiPropertyOptional({
    example: 3,
    description: 'Bị trừ từng ấy lần trong 30 ngày thì tăng 1 mức',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  recidivismCount?: number;
}
