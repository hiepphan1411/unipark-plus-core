import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsObject } from 'class-validator';
import type {
  BusinessConfigKind,
  BusinessConfigSection,
} from '../util/business-config.catalog';

export class BusinessConfigItemDto {
  @ApiProperty({ example: 'pricing.basePrice' })
  key!: string;

  @ApiProperty({ enum: ['parking', 'points', 'tiers', 'wallet'] })
  section!: BusinessConfigSection;

  @ApiProperty({ example: 'Phí mỗi lượt gửi' })
  label!: string;

  @ApiPropertyOptional({ example: 'Khách có gói tháng được miễn khoản này.' })
  hint?: string;

  @ApiProperty({ example: 'đ' })
  unit!: string;

  @ApiProperty({ enum: ['number', 'boolean'] })
  kind!: BusinessConfigKind;

  @ApiProperty({ example: 3000, description: 'Boolean trả 1/0.' })
  value!: number;

  @ApiProperty({ example: 3000 })
  defaultValue!: number;

  @ApiProperty({ example: 0 })
  min!: number;

  @ApiProperty({ example: 1000000 })
  max!: number;
}

export class UpdateBusinessConfigDto {
  @ApiProperty({
    example: { 'parking.totalSlots': 100, REPUTATION_PENALTY_MINOR: -5 },
    description: 'Chỉ gửi các key cần đổi ngoài biểu giá. Boolean gửi 1/0.',
  })
  @IsObject()
  values!: Record<string, number>;
}
