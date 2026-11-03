import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { NotificationService } from '../../notification/feature/notification.service';
import { NotificationType } from '../../notification/util/notification.constants';
import { UserPackageRepository } from '../data-access/user-package.repository';
import { UserPackage } from '../data-access/user-package.entity';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { PAYMENT_POLICY } from '../util/payment-parameters.policy';
import { AutoRenewResult, PaymentService } from './payment.service';

/**
 * Tự gia hạn gói tháng: mỗi 10 phút tìm gói vừa hết hạn còn bật autoRenew rồi mua lại đúng gói
 * đó từ ví. Chạy dày để khoảng "hết gói" (bị tính phí nếu lấy xe đúng lúc này) ngắn nhất có thể.
 *
 * Mỗi bản ghi chỉ được xử lý 1 lần (autoRenewHandledAt) dù thành công hay thất bại - ví không
 * đủ thì báo 1 lần, không trừ lại mỗi 10 phút.
 */
@Injectable()
export class PackageAutoRenewCron {
  private readonly logger = new Logger(PackageAutoRenewCron.name);

  constructor(
    private readonly userPackageRepository: UserPackageRepository,
    private readonly paymentService: PaymentService,
    private readonly notificationService: NotificationService,
    private readonly parameters: SystemParametersService,
  ) {}

  @Cron('*/10 * * * *', { name: 'package-auto-renew' })
  async handleAutoRenew(now: Date = new Date()): Promise<void> {
    const policy = await this.parameters.readPolicy(PAYMENT_POLICY);
    const since = new Date(
      now.getTime() - policy.autoRenewGraceHours * 60 * 60 * 1000,
    );
    let candidates: UserPackage[];
    try {
      candidates = await this.userPackageRepository.findAutoRenewCandidates(
        since,
        now,
      );
    } catch (error) {
      this.logger.error(`Không đọc được gói cần gia hạn: ${messageOf(error)}`);
      return;
    }

    // Repository đã sắp hạn giảm dần - bản ghi đầu tiên của mỗi user là gói hết hạn sau cùng
    const byUser = new Map<number, UserPackage[]>();
    for (const candidate of candidates) {
      const list = byUser.get(candidate.userId) ?? [];
      list.push(candidate);
      byUser.set(candidate.userId, list);
    }

    for (const [userId, records] of byUser) {
      // Từng user bọc riêng: 1 user lỗi không chặn gia hạn của những user còn lại
      try {
        await this.renewForUser(userId, records, now);
      } catch (error) {
        this.logger.error(
          `Tự gia hạn thất bại userId=${userId}: ${messageOf(error)} - sẽ thử lại lần chạy sau`,
        );
      }
    }
  }

  private async renewForUser(
    userId: number,
    records: UserPackage[],
    now: Date,
  ): Promise<void> {
    const ids = records.map((record) => record.id);

    // Vẫn còn gói khác (vd vừa tự mua thêm) -> không cần gia hạn
    if (await this.paymentService.hasActivePackage(userId)) {
      await this.userPackageRepository.markAutoRenewHandled(ids, now);
      return;
    }

    const result = await this.paymentService.autoRenewPackage(
      userId,
      records[0].packageId,
    );
    await this.userPackageRepository.markAutoRenewHandled(ids, now);
    this.logger.log(`Tự gia hạn userId=${userId}: ${result.status}`);
    await this.notify(userId, records[0].packageId, result);
  }

  private notify(
    userId: number,
    packageId: number,
    result: AutoRenewResult,
  ): Promise<void> {
    const data = { packageId: String(packageId), status: result.status };
    switch (result.status) {
      case 'RENEWED':
        return this.notificationService.send({
          userId,
          type: NotificationType.PACKAGE_RENEWED,
          title: 'Đã tự gia hạn gói tháng',
          body:
            `${result.packageName} đã được gia hạn, trừ ${formatVnd(result.price)} từ ví. ` +
            `Hiệu lực tới ${formatDate(result.expiresAt)}.`,
          data,
        });
      case 'INSUFFICIENT_BALANCE':
        return this.notificationService.send({
          userId,
          type: NotificationType.PACKAGE_EXPIRED,
          title: 'Gói tháng đã hết hạn',
          body:
            `Ví không đủ ${formatVnd(result.price)} để tự gia hạn ${result.packageName}. ` +
            'Nạp ví rồi mua lại gói để tiếp tục miễn phí gửi xe.',
          data,
        });
      case 'PACKAGE_UNAVAILABLE':
        return this.notificationService.send({
          userId,
          type: NotificationType.PACKAGE_EXPIRED,
          title: 'Gói tháng đã hết hạn',
          body: 'Gói bạn đang dùng đã ngừng bán nên không thể tự gia hạn. Hãy chọn gói khác trong mục Ví & Gói.',
          data,
        });
    }
  }
}

function formatVnd(amount: string): string {
  return `${Number(amount).toLocaleString('vi-VN')}đ`;
}

function formatDate(date: Date): string {
  return new Date(date).toLocaleDateString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
  });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
