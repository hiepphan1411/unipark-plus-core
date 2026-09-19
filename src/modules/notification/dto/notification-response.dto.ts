import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { NotificationType } from '../util/notification.constants';

export class NotificationResponseDto {
  @ApiProperty({
    example: 'f0c0a3d6-2a91-4f28-9c1e-7bd3f5a8e001',
    description: 'ID thông báo.',
  })
  id!: string;

  @ApiProperty({
    enum: NotificationType,
    example: NotificationType.CHECKOUT_SUCCESS,
    description:
      'Loại thông báo - client dùng để chọn icon/màu và màn hình đích.',
  })
  type!: NotificationType;

  @ApiProperty({
    example: 'Xe đã ra khỏi bãi',
    description: 'Tiêu đề thông báo.',
  })
  title!: string;

  @ApiProperty({
    example: 'Xe 59F1-987.65 đã check-out lúc 17:42, phí gửi 5.000đ.',
    description: 'Nội dung chi tiết.',
  })
  body!: string;

  @ApiPropertyOptional({
    example: { sessionId: '128', fee: '5000' },
    nullable: true,
    description:
      'Dữ liệu điều hướng kèm theo, null nếu thông báo không cần mở màn hình cụ thể.',
  })
  data!: Record<string, string> | null;

  @ApiProperty({ example: false, description: 'Đã đọc hay chưa.' })
  isRead!: boolean;

  @ApiProperty({
    example: '2026-09-19T10:42:00.000Z',
    description: 'Thời điểm tạo thông báo.',
  })
  createdAt!: Date;
}
