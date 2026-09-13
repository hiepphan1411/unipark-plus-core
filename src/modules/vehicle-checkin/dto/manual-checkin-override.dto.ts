import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';

export class ManualCheckinOverrideDto {
  @ApiProperty({
    example: 'AF52FAE5',
    description:
      'UID thẻ RFID khách đã quẹt (dùng để tra chủ thẻ/xe đã đăng ký).',
  })
  @IsString()
  cardUid!: string;

  @ApiProperty({
    example: '51H-123.45',
    description:
      'Biển số nhân viên nhập tay sau khi tự xác nhận qua camera (AI không nhận diện được sau nhiều lần).',
  })
  @IsString()
  plate!: string;
}
