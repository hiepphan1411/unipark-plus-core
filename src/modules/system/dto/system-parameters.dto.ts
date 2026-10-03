import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

export enum SystemParameterDataType {
  STRING = 'string',
  NUMBER = 'number',
  BOOLEAN = 'boolean',
  URL = 'url',
  HTML = 'html',
  FILE = 'file',
  IMAGE = 'image',
  SECRET = 'secret',
}

export const SYSTEM_PARAMETER_TAG_PATTERN = /^[A-Z0-9_.:-]+$/;

function normalizeTag(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().toUpperCase() : value;
}

function normalizeText(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function parseBoolean(value: unknown): unknown {
  if (value === 'true' || value === true) return true;
  if (value === 'false' || value === false) return false;
  return value;
}

export class ListSystemParametersQueryDto {
  @ApiPropertyOptional({ description: 'Keyword for tag, module, description' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Transform(({ value }) => normalizeText(value))
  q?: string;

  @ApiPropertyOptional({ example: 'auth' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Transform(({ value }) => normalizeText(value))
  module?: string;

  @ApiPropertyOptional({ enum: SystemParameterDataType })
  @IsOptional()
  @IsEnum(SystemParameterDataType)
  dataType?: SystemParameterDataType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => parseBoolean(value))
  isVisible?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => parseBoolean(value))
  isConfigWeb?: boolean;
}

export class CreateSystemParameterDto {
  @ApiProperty({ example: 'JWT_ACCESS_EXPIRES_IN' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @Matches(SYSTEM_PARAMETER_TAG_PATTERN)
  @Transform(({ value }) => normalizeTag(value))
  tag!: string;

  @ApiProperty({ example: '15m' })
  @IsString()
  value!: string;

  @ApiPropertyOptional({ example: 'JWT access token lifetime.' })
  @IsOptional()
  @IsString()
  @Transform(({ value }) => normalizeText(value))
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isVisible?: boolean;

  @ApiPropertyOptional({ example: 'auth' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Transform(({ value }) => normalizeText(value))
  module?: string;

  @ApiProperty({ enum: SystemParameterDataType })
  @IsEnum(SystemParameterDataType)
  dataType!: SystemParameterDataType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isMulti?: boolean;

  @ApiPropertyOptional({ example: '15m' })
  @IsOptional()
  @IsString()
  defaultValue?: string;

  @ApiPropertyOptional({ example: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isConfigWeb?: boolean;
}

export class UpdateSystemParameterDto extends PartialType(
  CreateSystemParameterDto,
) {}

export class SystemParameterDto {
  @ApiProperty() id!: number;
  @ApiProperty() tag!: string;
  @ApiProperty({ type: String, nullable: true })
  value!: string | null;
  @ApiProperty({ type: String, nullable: true })
  description!: string | null;
  @ApiProperty() isVisible!: boolean;
  @ApiProperty({ type: Number, nullable: true })
  createdBy!: number | null;
  @ApiProperty() createdAt!: Date;
  @ApiProperty({ type: Number, nullable: true })
  updatedBy!: number | null;
  @ApiProperty({ type: Date, nullable: true })
  updatedAt!: Date | null;
  @ApiProperty({ type: String, nullable: true })
  module!: string | null;
  @ApiProperty({ enum: SystemParameterDataType })
  dataType!: string;
  @ApiProperty() isMulti!: boolean;
  @ApiProperty({ type: String, nullable: true })
  defaultValue!: string | null;
  @ApiProperty() sortOrder!: number;
  @ApiProperty() isConfigWeb!: boolean;
  @ApiProperty() valueMasked!: boolean;
  @ApiProperty() defaultValueMasked!: boolean;
}
