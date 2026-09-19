import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class RemoveFcmTokenDto {
  @ApiProperty({
    example: 'fMEp0v9yS0m...:APA91bH9Xq...',
    description: 'Token cần hủy - thiết bị tương ứng sẽ không nhận push nữa.',
  })
  @IsString()
  @MinLength(10)
  @MaxLength(4096)
  fcmToken!: string;
}
