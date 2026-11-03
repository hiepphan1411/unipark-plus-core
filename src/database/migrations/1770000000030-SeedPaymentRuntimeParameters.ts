import { MigrationInterface, QueryRunner } from 'typeorm';
import {
  insertRuntimeParameters,
  RuntimeParameterSeed,
} from '../seeds/insert-runtime-parameters';

// Immutable snapshot: do not import live policy defaults into historical migrations.
export const PAYMENT_PARAMETER_SEEDS: readonly RuntimeParameterSeed[] = [
  {
    tag: 'MIN_TOPUP_AMOUNT',
    value: '10000',
    module: 'payment',
    description:
      'Số tiền nạp ví nhỏ nhất cho một yêu cầu, đơn vị đồng. Phải lớn hơn 0 và không vượt MAX_TOPUP_AMOUNT; chỉ áp dụng yêu cầu mới.',
  },
  {
    tag: 'MAX_TOPUP_AMOUNT',
    value: '50000000',
    module: 'payment',
    description:
      'Số tiền nạp ví lớn nhất cho một yêu cầu, đơn vị đồng. Không nhỏ hơn MIN_TOPUP_AMOUNT; không thay số tiền trên yêu cầu hoặc QR đã tạo.',
  },
  {
    tag: 'RENEW_WINDOW_DAYS',
    value: '2',
    module: 'payment',
    description:
      'Số ngày còn lại tối đa để gói được đánh dấu có thể gia hạn; dùng cho thông tin hiển thị gói, không phải khoảng tự gia hạn sau khi hết hạn.',
  },
  {
    tag: 'AUTO_RENEW_GRACE_HOURS',
    value: '24',
    module: 'payment',
    description:
      'Số giờ kể từ lúc gói hết hạn mà tác vụ tự gia hạn còn xét xử lý. Không thay lịch chạy tác vụ, không xử lý lại gói đã hoàn tất.',
  },
  {
    tag: 'FULL_REFUND_WINDOW_HOURS',
    value: '24',
    module: 'payment',
    description:
      'Số giờ kể từ lúc mua để hủy gói hoàn 100% khi chưa có lượt gửi xe; bao gồm đúng mốc giờ. Khác chính sách yêu cầu hoàn tiền PACKAGE_REFUND_WINDOW_HOURS (mặc định 48 giờ).',
  },
  {
    tag: 'CANCELLATION_FEE_PERCENT',
    value: '20',
    module: 'payment',
    description:
      'Phí hủy tính theo phần trăm, từ 0 đến 100, trừ trên tiền của các ngày tròn chưa sử dụng. Không trừ phí ở nhánh gói chưa bắt đầu hoặc hoàn toàn bộ trong cửa sổ hủy.',
  },
  {
    tag: 'MIN_REFUNDABLE_REMAINING_DAYS',
    value: '1',
    module: 'payment',
    description:
      'Số ngày tròn còn lại tối thiểu để được tính hoàn tiền theo tỷ lệ khi hủy gói. Ít hơn ngưỡng này không có khoản hoàn theo tỷ lệ; không áp dụng hồi tố giao dịch cũ.',
  },
];
export class SeedPaymentRuntimeParameters1770000000030 implements MigrationInterface {
  name = 'SeedPaymentRuntimeParameters1770000000030';
  async up(runner: QueryRunner): Promise<void> {
    await insertRuntimeParameters(runner, PAYMENT_PARAMETER_SEEDS);
  }
  async down(): Promise<void> {
    /* Retain administrator-edited configuration when reverting application code. */
  }
}
