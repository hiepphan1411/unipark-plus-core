import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';
import { NotificationType } from '../util/notification.constants';

export class SendNotificationDto {
  @ApiProperty({
    description: 'Danh sách ID người dùng nhận thông báo',
    example: [1, 2, 3],
  })
  @IsArray()
  @IsNumber({}, { each: true })
  @IsNotEmpty()
  userIds!: number[];

  @ApiProperty({
    description: 'Tiêu đề thông báo',
    example: 'Cảnh báo bảo mật',
  })
  @IsString()
  @IsNotEmpty()
  title!: string;

  @ApiProperty({
    description: 'Nội dung thông báo',
    example: 'Có một lượt đăng nhập bất thường vào tài khoản của bạn.',
  })
  @IsString()
  @IsNotEmpty()
  body!: string;

  @ApiPropertyOptional({
    description: 'Loại thông báo',
    enum: NotificationType,
  })
  @IsEnum(NotificationType)
  @IsOptional()
  type?: NotificationType;
}
