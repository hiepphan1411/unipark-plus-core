import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { GateOverrideContextDto } from './gate-audit.dto';

export class ManualCheckinOverrideDto extends GateOverrideContextDto {
  @ApiPropertyOptional({
    example: 'AF52FAE5',
    description:
      'UID thẻ RFID nếu đang xử lý tiếp 1 lượt quẹt thẻ (AI thất bại): biển số phải thuộc chủ ' +
      'thẻ. Bỏ trống = bảo vệ chỉ nhập biển số: xe đã đăng ký thì gắn phiên cho chủ xe, chưa ' +
      'đăng ký thì ghi nhận là khách vãng lai.',
  })
  @IsOptional()
  @IsString()
  cardUid?: string;

  @ApiProperty({
    example: '51H-123.45',
    description:
      'Biển số nhân viên nhập tay sau khi tự xác nhận qua camera (AI không nhận diện được sau nhiều lần).',
  })
  @IsString()
  @IsNotEmpty()
  plate!: string;
}
