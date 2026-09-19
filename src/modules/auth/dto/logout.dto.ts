import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class LogoutDto {
  @ApiPropertyOptional({
    example: 'fMEp0v9yS0m...:APA91bH9Xq...',
    description:
      'FCM token của thiết bị đang đăng xuất. Gửi kèm để Backend hủy luôn đăng ký nhận push, ' +
      'nếu không máy này vẫn nhận thông báo của tài khoản vừa đăng xuất.',
  })
  @IsOptional()
  @IsString()
  @MinLength(10)
  @MaxLength(4096)
  fcmToken?: string;
}
