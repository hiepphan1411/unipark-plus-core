import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsISO8601,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

const MAX_PRICE = 1_000_000;

export enum PricingRuleStatus {
  SCHEDULED = 'SCHEDULED',
  ACTIVE = 'ACTIVE',
  SUPERSEDED = 'SUPERSEDED',
}

export class CreatePricingRuleDto {
  @ApiProperty({ minLength: 1, maxLength: 100 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @Length(1, 100)
  name!: string;

  @ApiProperty({ minimum: 0, maximum: MAX_PRICE, example: 5000 })
  @IsInt()
  @Min(0)
  @Max(MAX_PRICE)
  basePrice!: number;

  @ApiProperty({ minimum: 0, maximum: MAX_PRICE, example: 15000 })
  @IsInt()
  @Min(0)
  @Max(MAX_PRICE)
  overnightPenalty!: number;

  @ApiProperty({
    format: 'date-time',
    description: 'Ngày/giờ bắt đầu phải nằm trong tương lai và có múi giờ.',
    example: '2027-01-01T08:00:00+07:00',
  })
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(/T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/, {
    message: 'Ngày/giờ áp dụng phải có giờ và múi giờ.',
  })
  effectiveFrom!: string;
}

export class PricingRuleResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  basePrice!: number;

  @ApiProperty()
  overnightPenalty!: number;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  effectiveFrom!: Date | null;

  @ApiProperty({ enum: PricingRuleStatus })
  status!: PricingRuleStatus;
}
