import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class TaoKhieuNaiDto {
  @ApiProperty({ format: 'uuid', description: 'Sự kiện vi phạm bị khiếu nại' })
  @IsUUID()
  suKienGocId!: string;

  @ApiProperty({
    example: 'Xe tôi đậu đúng ô, camera nhận nhầm do bị che khuất',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  lyDoKhieuNai!: string;

  @ApiPropertyOptional({ example: 'https://cdn.unipark.vn/complaints/xyz.jpg' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  anhDinhKem?: string;
}
