import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { HealthState } from '../util/monitoring.constants';

const STATES = ['up', 'degraded', 'down', 'unknown'];

export class HealthComponentDto {
  @ApiProperty({ example: 'postgres' }) key!: string;
  @ApiProperty({ example: 'Cơ sở dữ liệu PostgreSQL' }) label!: string;
  @ApiProperty({ enum: STATES }) state!: HealthState;
  @ApiProperty({ example: 'Hoạt động' }) stateLabel!: string;
  @ApiProperty({ description: 'Hỏng thì cổng vào/ra không chạy được' })
  critical!: boolean;
  @ApiProperty({ example: 'Phản hồi 3 ms' }) detail!: string;
  @ApiPropertyOptional({ nullable: true, example: 3 }) latencyMs!:
    number | null;
  @ApiPropertyOptional({
    nullable: true,
    description: 'Lúc đổi sang trạng thái hiện tại',
  })
  since!: string | null;
}

export class HealthEventDto {
  @ApiProperty() time!: string;
  @ApiProperty() message!: string;
}

export class SystemHealthDto {
  @ApiProperty({ enum: STATES }) overall!: HealthState;
  @ApiProperty() checkedAt!: string;
  @ApiProperty({ description: 'Tiến trình backend chạy từ lúc này' })
  startedAt!: string;
  @ApiProperty() uptimeSeconds!: number;
  @ApiProperty({ type: HealthComponentDto, isArray: true })
  components!: HealthComponentDto[];
  @ApiProperty({
    type: HealthEventDto,
    isArray: true,
    description: 'Các lần đổi trạng thái gần nhất',
  })
  events!: HealthEventDto[];
}
