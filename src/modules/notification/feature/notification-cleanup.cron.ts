import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { NotificationService } from './notification.service';

/**
 * Dọn thông báo cũ hàng ngày lúc 3:00 sáng giờ Việt Nam - giờ thấp điểm, xóa hàng loạt không
 * ảnh hưởng người dùng. Không có bước dọn này thì bảng `notifications` phình vô hạn theo thời
 * gian (mỗi lượt vào/ra bãi đều sinh thông báo) và truy vấn danh sách chậm dần.
 *
 * Khai timeZone tường minh: server deploy có thể chạy UTC, để mặc định thì cron nổ lúc 10h sáng
 * giờ VN - đúng giờ cao điểm.
 */
@Injectable()
export class NotificationCleanupCron {
  private readonly logger = new Logger(NotificationCleanupCron.name);

  constructor(private readonly notificationService: NotificationService) {}

  @Cron('0 3 * * *', {
    name: 'notification-cleanup',
    timeZone: 'Asia/Ho_Chi_Minh',
  })
  async handleCleanup(): Promise<void> {
    const retentionDays = this.notificationService.retentionDays;
    try {
      const deletedCount = await this.notificationService.deleteExpired();
      this.logger.log(
        `Đã xóa ${deletedCount} thông báo cũ hơn ${retentionDays} ngày`,
      );
    } catch (error) {
      // Cron lỗi không được làm sập tiến trình - lần chạy hôm sau sẽ dọn bù.
      this.logger.error(
        `Dọn thông báo cũ thất bại: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
