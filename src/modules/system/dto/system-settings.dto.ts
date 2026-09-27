import { ApiProperty } from '@nestjs/swagger';
import { IsObject } from 'class-validator';

export class SystemSettingItemDto {
  @ApiProperty({ example: 'parking.totalSlots' })
  key!: string;

  @ApiProperty({ example: 'parking' })
  group!: string;

  @ApiProperty({ example: 'Tổng số chỗ đỗ' })
  label!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty({ example: 'chỗ' })
  unit!: string;

  @ApiProperty({ example: 500 })
  value!: number;

  @ApiProperty({ example: 500 })
  defaultValue!: number;

  @ApiProperty({ example: 1 })
  min!: number;

  @ApiProperty({ example: 100000 })
  max!: number;

  @ApiProperty({ type: Date, nullable: true })
  updatedAt!: Date | null;
}

export class UpdateSystemSettingsDto {
  @ApiProperty({
    example: { 'parking.totalSlots': 600, 'reputation.initialPoints': 100 },
    description: 'Map key -> giá trị số, chỉ gửi các key cần đổi',
  })
  @IsObject()
  values!: Record<string, number>;
}
