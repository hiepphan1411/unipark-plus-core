import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { DevicePlatform } from '../util/notification.constants';

export class RegisterFcmTokenDto {
  @ApiProperty({
    example: 'fMEp0v9yS0m...:APA91bH9Xq...',
    description:
      'Registration token do Firebase SDK phía client sinh ra sau khi người dùng cấp quyền nhận thông báo.',
  })
  @IsString()
  @MinLength(10)
  @MaxLength(4096)
  fcmToken!: string;

  @ApiPropertyOptional({
    example: 'iPhone của Hiệp',
    description:
      'Tên thiết bị do client tự đặt, chỉ dùng để người dùng nhận ra thiết bị.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  deviceName?: string;

  @ApiProperty({
    enum: DevicePlatform,
    example: DevicePlatform.ANDROID,
    description: 'Nền tảng của thiết bị đang đăng ký.',
  })
  @IsEnum(DevicePlatform)
  platform!: DevicePlatform;
}
