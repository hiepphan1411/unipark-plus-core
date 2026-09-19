import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { UserRole } from '../../auth/util/auth.constants';
import {
  NOTIFICATION_TITLE_MAX_LENGTH,
  NotificationType,
} from '../util/notification.constants';

export class BroadcastNotificationDto {
  @ApiProperty({
    example: 'Bãi xe đóng cửa sớm',
    description:
      'Tiêu đề thông báo hiển thị trên push và trong danh sách in-app.',
    maxLength: NOTIFICATION_TITLE_MAX_LENGTH,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(NOTIFICATION_TITLE_MAX_LENGTH)
  title!: string;

  @ApiProperty({
    example: 'Bãi xe đóng cửa lúc 22h hôm nay do bảo trì hệ thống điện.',
    description: 'Nội dung chi tiết của thông báo.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  body!: string;

  @ApiPropertyOptional({
    enum: UserRole,
    example: UserRole.STUDENT,
    description:
      'Chỉ gửi cho vai trò này. Bỏ trống thì gửi cho toàn bộ người dùng đang hoạt động.',
  })
  @IsOptional()
  @IsEnum(UserRole)
  targetRole?: UserRole;

  @ApiPropertyOptional({
    enum: NotificationType,
    example: NotificationType.SYSTEM_ANNOUNCEMENT,
    default: NotificationType.SYSTEM_ANNOUNCEMENT,
    description:
      'Loại thông báo - mặc định SYSTEM_ANNOUNCEMENT, chỉ đổi khi Admin cần gửi thay module nghiệp vụ.',
  })
  @IsOptional()
  @IsEnum(NotificationType)
  type?: NotificationType;
}
