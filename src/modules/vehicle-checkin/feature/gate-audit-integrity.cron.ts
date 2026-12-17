import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { UserRole } from '../../auth/util/auth.constants';
import { NotificationService } from '../../notification/feature/notification.service';
import { NotificationType } from '../../notification/util/notification.constants';
import { GateAuditService } from './gate-audit.service';

/** Mỗi đêm tính lại chuỗi băm nhật ký can thiệp cổng; lệch thì báo quản trị viên ngay. */
@Injectable()
export class GateAuditIntegrityCron {
  private readonly logger = new Logger(GateAuditIntegrityCron.name);

  constructor(
    private readonly gateAuditService: GateAuditService,
    private readonly notificationService: NotificationService,
  ) {}

  @Cron('10 4 * * *', {
    name: 'gate-audit-integrity',
    timeZone: 'Asia/Ho_Chi_Minh',
  })
  async handleVerify(): Promise<boolean> {
    try {
      const result = await this.gateAuditService.verify();
      if (result.ok) {
        this.logger.log(
          `Nhật ký can thiệp cổng toàn vẹn: ${result.checked} dòng, đầu chuỗi #${result.headSeq ?? 0}`,
        );
        return true;
      }
      this.logger.error(
        `NHẬT KÝ CAN THIỆP CỔNG BỊ SỬA tại dòng ${result.brokenAt?.id} (chain_seq ${result.brokenAt?.chainSeq}): ${result.brokenAt?.reason}`,
      );
      await this.notificationService.sendToRole({
        role: UserRole.ADMIN,
        type: NotificationType.SYSTEM_ANNOUNCEMENT,
        title: 'Nhật ký can thiệp cổng bị sửa',
        body: `Chuỗi băm lệch từ dòng #${result.brokenAt?.chainSeq ?? '?'}: ${result.brokenAt?.reason ?? 'không rõ'}. Kiểm tra quyền truy cập cơ sở dữ liệu.`,
      });
      return false;
    } catch (error) {
      this.logger.error(
        `Kiểm tra chuỗi băm nhật ký cổng thất bại: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
