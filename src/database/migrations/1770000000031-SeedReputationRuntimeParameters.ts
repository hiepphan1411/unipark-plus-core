import { MigrationInterface, QueryRunner } from 'typeorm';
import {
  insertRuntimeParameters,
  RuntimeParameterSeed,
} from '../seeds/insert-runtime-parameters';

export const REPUTATION_PARAMETER_SEEDS: readonly RuntimeParameterSeed[] = [
  {
    tag: 'REPUTATION_PENALTY_RULES',
    value:
      '[{"eventType":"VIOLATION_MINOR","points":-3},{"eventType":"VIOLATION_MODERATE","points":-7},{"eventType":"VIOLATION_SEVERE","points":-15},{"eventType":"FRAUD_SUSPECTED","points":-20}]',
    module: 'reputation',
    dataType: 'string',
    isMulti: true,
    description:
      'Mảng JSON gồm đúng 4 đối tượng {"eventType":"LOAI_SU_KIEN","points":-3}: VIOLATION_MINOR (nhẹ), VIOLATION_MODERATE (trung bình), VIOLATION_SEVERE (nghiêm trọng), FRAUD_SUSPECTED (nghi vấn gian lận). points là số nguyên âm hoặc 0, không trùng/thiếu loại. Nhập toàn bộ mảng [...], không nhập dấu ... trong dữ liệu thật. Chỉ áp dụng sự kiện mới; khiếu nại vẫn hoàn số điểm thực tế đã trừ ở sự kiện gốc.',
  },
  {
    tag: 'REPUTATION_CLEAN_CHECKIN_POINTS',
    value: '1',
    module: 'reputation',
    description:
      'Số điểm thưởng cho một sự kiện gửi xe đúng quy định. Nhập số nguyên không âm; chỉ áp dụng lượt mới, không cộng lại các sự kiện cũ.',
  },
  {
    tag: 'REPUTATION_EXCELLENT_THRESHOLD',
    value: '90',
    module: 'reputation',
    description:
      'Điểm uy tín tối thiểu để xếp loại Xuất sắc. Phải lớn hơn REPUTATION_GOOD_THRESHOLD; nhãn và biểu đồ dashboard cùng dùng ngưỡng này.',
  },
  {
    tag: 'REPUTATION_GOOD_THRESHOLD',
    value: '70',
    module: 'reputation',
    description:
      'Điểm uy tín tối thiểu để xếp loại Tốt; nhỏ hơn ngưỡng Xuất sắc và lớn hơn REPUTATION_IMPROVEMENT_THRESHOLD.',
  },
  {
    tag: 'REPUTATION_IMPROVEMENT_THRESHOLD',
    value: '50',
    module: 'reputation',
    description:
      'Điểm uy tín tối thiểu của nhóm Cần cải thiện. Thấp hơn mốc này là Cảnh báo; phải nhỏ hơn ngưỡng Tốt, không nhỏ hơn 0.',
  },
  {
    tag: 'REPUTATION_SUMMARY_WINDOW_DAYS',
    value: '30',
    module: 'reputation',
    description:
      'Số ngày gần đây dùng thống kê số vi phạm trong phần tổng quan uy tín tài khoản. Nhập số nguyên dương; không xóa hay tính lại lịch sử điểm.',
  },
  {
    tag: 'ADMIN_VIOLATION_WINDOW_DAYS',
    value: '30',
    module: 'reputation',
    description:
      'Số ngày gần đây để đếm vi phạm trên chi tiết người dùng của quản trị. Nhập số nguyên dương; độc lập với cửa sổ thống kê uy tín cá nhân.',
  },
];
export class SeedReputationRuntimeParameters1770000000031 implements MigrationInterface {
  name = 'SeedReputationRuntimeParameters1770000000031';
  async up(runner: QueryRunner): Promise<void> {
    await insertRuntimeParameters(runner, REPUTATION_PARAMETER_SEEDS);
  }
  async down(): Promise<void> {
    /* Preserve administrator-edited configuration when reverting code. */
  }
}
