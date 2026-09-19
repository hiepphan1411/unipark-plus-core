import { ApiProperty } from '@nestjs/swagger';
import { NotificationResponseDto } from './notification-response.dto';

export class NotificationListResponseDto {
  @ApiProperty({
    type: [NotificationResponseDto],
    description: 'Thông báo trong trang hiện tại, mới nhất trước.',
  })
  items!: NotificationResponseDto[];

  @ApiProperty({
    example: 42,
    description: 'Tổng số thông báo của user (mọi trang).',
  })
  total!: number;

  @ApiProperty({ example: 1, description: 'Trang hiện tại (bắt đầu từ 1).' })
  page!: number;

  @ApiProperty({ example: 20, description: 'Số bản ghi mỗi trang.' })
  limit!: number;

  @ApiProperty({
    example: 3,
    description: 'Số thông báo chưa đọc - client dùng làm badge đỏ.',
  })
  unreadCount!: number;
}
