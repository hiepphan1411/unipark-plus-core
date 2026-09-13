import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';

export class ManualCheckoutOverrideDto {
  @ApiProperty({
    example: '51H-123.45',
    description:
      'Biển số nhân viên nhập tay sau khi tự xác nhận qua camera, dùng để tìm phiên gửi xe đang mở.',
  })
  @IsString()
  plate!: string;
}
