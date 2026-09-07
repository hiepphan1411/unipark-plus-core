import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsUrl } from 'class-validator';

export class TriggerCameraDto {
  @ApiProperty({
    example: 'http://192.168.1.50/capture',
    description:
      'Địa chỉ URL route /capture của ESP32-CAM (vd: http://192.168.1.50/capture)',
  })
  @IsUrl({ require_tld: false })
  @IsNotEmpty()
  cameraUrl!: string;
}
