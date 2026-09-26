import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsPositive,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export class ViolationWebhookDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  cameraId!: string;

  @ApiPropertyOptional({ description: 'Bắt buộc nếu không có vehicleId' })
  @ValidateIf((o: ViolationWebhookDto) => o.vehicleId === undefined)
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  userId?: number;

  @ApiPropertyOptional({ description: 'Bắt buộc nếu không có userId' })
  @ValidateIf((o: ViolationWebhookDto) => o.userId === undefined)
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  vehicleId?: number;

  @ApiProperty({ enum: [1, 2, 3], example: 2 })
  @Type(() => Number)
  @IsIn([1, 2, 3])
  violationLevel!: 1 | 2 | 3;

  @ApiProperty({ example: 'https://cdn.unipark.vn/violations/abc.jpg' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  imageUrl!: string;
}
