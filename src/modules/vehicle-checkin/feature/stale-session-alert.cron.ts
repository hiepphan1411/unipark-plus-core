import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { NotificationService } from '../../notification/feature/notification.service';
import { NotificationType } from '../../notification/util/notification.constants';
import { UserRole } from '../../auth/util/auth.constants';

/** Xe nằm trong bãi quá số ngày này thì coi là bỏ quên/bỏ xe - cần người tới kiểm tra. */
export const STALE_SESSION_DAYS = 3;
const MAX_SESSIONS_PER_RUN = 200;
const PLATES_IN_SUMMARY = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Mỗi sáng báo các xe gửi quá lâu: admin nhận một bản tóm tắt để bảo vệ ra kiểm tra, chủ xe
 * (nếu có tài khoản) được nhắc lấy xe. Phạt qua đêm vẫn tính khi xe ra như thường - cron này chỉ
 * nhắc, không tự đóng phiên hay thu tiền, vì xe còn nằm trong bãi thật.
 */
@Injectable()
export class StaleSessionAlertCron {
  private readonly logger = new Logger(StaleSessionAlertCron.name);

  constructor(
    private readonly repository: VehicleCheckinRepository,
    private readonly notificationService: NotificationService,
  ) {}

  @Cron('0 8 * * *', {
    name: 'stale-session-alert',
    timeZone: 'Asia/Ho_Chi_Minh',
  })
  async handleAlert(now: Date = new Date()): Promise<number> {
    try {
      const sessions = await this.repository.findSessionsOpenBefore(
        new Date(now.getTime() - STALE_SESSION_DAYS * DAY_MS),
        MAX_SESSIONS_PER_RUN,
      );
      if (sessions.length === 0) {
        return 0;
      }
      const days = (entry: Date) =>
        Math.floor((now.getTime() - new Date(entry).getTime()) / DAY_MS);
      const sample = sessions
        .slice(0, PLATES_IN_SUMMARY)
        .map((s) => `${s.entryPlate} (${days(s.entryTime)} ngày)`)
        .join(', ');
      await this.notificationService.sendToRole({
        role: UserRole.ADMIN,
        type: NotificationType.SYSTEM_ANNOUNCEMENT,
        title: `${sessions.length} xe gửi quá ${STALE_SESSION_DAYS} ngày`,
        body: `Cần bảo vệ kiểm tra: ${sample}${sessions.length > PLATES_IN_SUMMARY ? '…' : ''}`,
        data: { kind: 'STALE_SESSIONS', count: String(sessions.length) },
      });
      for (const session of sessions) {
        if (!session.userId) continue;
        void this.notificationService.send({
          userId: session.userId,
          type: NotificationType.SYSTEM_ANNOUNCEMENT,
          title: 'Xe của bạn vẫn còn trong bãi',
          body: `Xe ${session.entryPlate} đã gửi ${days(session.entryTime)} ngày. Vui lòng lấy xe hoặc liên hệ bảo vệ nếu có sự cố.`,
          data: { sessionId: String(session.id) },
        });
      }
      this.logger.warn(
        `Có ${sessions.length} phiên gửi xe mở quá ${STALE_SESSION_DAYS} ngày - đã báo admin và chủ xe`,
      );
      return sessions.length;
    } catch (error) {
      this.logger.error(
        `Kiểm tra xe gửi quá lâu thất bại: ${error instanceof Error ? error.message : String(error)}`,
      );
      return 0;
    }
  }
}
