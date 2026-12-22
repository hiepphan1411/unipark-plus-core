import { Injectable, Logger } from '@nestjs/common';
import { UserRole } from '../../../auth/util/auth.constants';
import { NotificationService } from '../../../notification/feature/notification.service';
import { NotificationType } from '../../../notification/util/notification.constants';
import { PricingRuleResponseDto } from './pricing-rule.dto';
import { PricingService } from './pricing.service';

/** Chỉ người gửi xe có tài khoản; khách vãng lai xem giá niêm yết ở cổng. */
const RECIPIENT_ROLES = [UserRole.STUDENT, UserRole.LECTURER];

const VN_DATE_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function formatMoment(date: Date): string {
  const parts = Object.fromEntries(
    VN_DATE_TIME.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return `${parts.hour}:${parts.minute} ngày ${parts.day}/${parts.month}/${parts.year}`;
}

const formatVnd = (amount: number) => `${amount.toLocaleString('vi-VN')}đ`;

function describeChange(label: string, from: number, to: number): string {
  return from === to
    ? `${label} giữ nguyên ${formatVnd(to)}`
    : `${label} đổi từ ${formatVnd(from)} thành ${formatVnd(to)}`;
}

/** Báo cho người gửi xe khi admin lên lịch hoặc huỷ lịch đổi giá. */
@Injectable()
export class PricingNoticeService {
  private readonly logger = new Logger(PricingNoticeService.name);
  // Gửi lần lượt: huỷ ngay sau khi lên lịch thì tin huỷ không được tới trước tin đổi giá
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly pricingService: PricingService,
    private readonly notificationService: NotificationService,
  ) {}

  /** Không cần await: gửi cho cả nghìn tài khoản không được giữ request của admin. */
  announceScheduled(rule: PricingRuleResponseDto): Promise<void> {
    return this.enqueue(rule, (previous, startsAt) => ({
      title: 'Thay đổi phí gửi xe',
      body:
        `Từ ${startsAt}, ` +
        `${describeChange('phí mỗi lượt', previous.basePrice, rule.basePrice)}, ` +
        `${describeChange('phí qua đêm', previous.overnightPenalty, rule.overnightPenalty)}. ` +
        'Xe vào bãi trước thời điểm này vẫn tính theo giá cũ.',
    }));
  }

  announceCancelled(rule: PricingRuleResponseDto): Promise<void> {
    return this.enqueue(rule, (previous, startsAt) => ({
      title: 'Huỷ thay đổi phí gửi xe',
      body:
        `Mức phí dự kiến áp dụng từ ${startsAt} đã được huỷ. ` +
        `Phí gửi xe tại thời điểm đó vẫn là ${formatVnd(previous.basePrice)} mỗi lượt, ` +
        `gửi qua đêm thêm ${formatVnd(previous.overnightPenalty)}.`,
    }));
  }

  private enqueue(
    rule: PricingRuleResponseDto,
    compose: (
      previous: PricingRuleResponseDto,
      startsAt: string,
    ) => { title: string; body: string },
  ): Promise<void> {
    this.queue = this.queue.then(async () => {
      try {
        await this.send(rule, compose);
      } catch (error) {
        // Giá đã lưu xong, không để lỗi gửi tin làm hỏng thao tác của admin
        this.logger.error(
          `Gửi thông báo biểu giá #${rule.id} thất bại: ${(error as Error).message}`,
        );
      }
    });
    return this.queue;
  }

  private async send(
    rule: PricingRuleResponseDto,
    compose: Parameters<PricingNoticeService['enqueue']>[1],
  ): Promise<void> {
    if (!rule.effectiveFrom) return;
    const previous = await this.pricingService.getRuleBefore(
      rule.effectiveFrom,
    );
    // Chỉ đổi tên biểu giá, mức phí như cũ thì không có gì để báo
    if (
      !previous ||
      (previous.basePrice === rule.basePrice &&
        previous.overnightPenalty === rule.overnightPenalty)
    ) {
      return;
    }

    const content = compose(previous, formatMoment(rule.effectiveFrom));
    for (const role of RECIPIENT_ROLES) {
      await this.notificationService.sendToRole({
        role,
        type: NotificationType.PRICING_CHANGED,
        data: { pricingRuleId: String(rule.id) },
        ...content,
      });
    }
  }
}
