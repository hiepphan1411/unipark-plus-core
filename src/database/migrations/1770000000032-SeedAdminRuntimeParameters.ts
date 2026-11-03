import { MigrationInterface, QueryRunner } from 'typeorm';
import {
  insertRuntimeParameters,
  RuntimeParameterSeed,
} from '../seeds/insert-runtime-parameters';

export const ADMIN_PARAMETER_SEEDS: readonly RuntimeParameterSeed[] = [
  {
    tag: 'MAX_CUSTOM_RANGE_DAYS',
    value: '366',
    module: 'admin',
    description:
      'Số ngày tối đa của khoảng tùy chọn trên dashboard, tính cả ngày đầu và ngày cuối. Không thay các lựa chọn nhanh 7/30/90 ngày.',
  },
  {
    tag: 'MAX_REPORT_DAYS',
    value: '366',
    module: 'admin',
    description:
      'Số ngày tối đa cho một lần lập báo cáo quản trị, tính cả hai đầu. Ví dụ 01/11 đến 03/11 là 3 ngày.',
  },
  {
    tag: 'LOW_REPUTATION_LIMIT',
    value: '5',
    module: 'admin',
    description:
      'Số tài khoản tối đa trong danh sách uy tín thấp trên dashboard quản trị; không phải ngưỡng điểm uy tín.',
  },
  {
    tag: 'RECENT_SESSIONS_LIMIT',
    value: '8',
    module: 'admin',
    description:
      'Số phiên gửi xe gần nhất hiển thị trên dashboard bảo vệ; không giới hạn lịch sử phiên lưu trong hệ thống.',
  },
  {
    tag: 'PENDING_REVIEWS_LIMIT',
    value: '5',
    module: 'admin',
    description:
      'Số phiên chờ kiểm tra tối đa trong danh sách dashboard bảo vệ; không thay tổng số phiên chờ xử lý.',
  },
  {
    tag: 'ACCOUNT_SEARCH_LIMIT',
    value: '10',
    module: 'admin',
    description:
      'Số tài khoản tối đa trả về khi tìm kiếm nhanh trong quản trị người dùng. Không thay kích thước phân trang danh sách.',
  },
  {
    tag: 'USER_ACCOUNT_SEARCH_LIMIT',
    value: '20',
    module: 'admin',
    description:
      'Số kết quả mặc định khi tìm tài khoản đang hoạt động để gán thẻ RFID. Nếu lời gọi nội bộ truyền giới hạn riêng thì ưu tiên giới hạn đó.',
  },
  {
    tag: 'MAX_SHIFT_REPEAT_WEEKS',
    value: '26',
    module: 'admin',
    description:
      'Số tuần lặp thêm tối đa khi tạo ca trực hằng tuần; 0 chỉ tạo ca gốc. Số tuần làm tròn xuống; không đổi kiểm tra trùng ca hoặc nghỉ phép.',
  },
  {
    tag: 'MAX_SHIFT_QUERY_DAYS',
    value: '62',
    module: 'admin',
    description:
      'Chênh lệch tối đa giữa ngày cuối và ngày đầu khi xem lịch trực. Giá trị 62 cho phép xem 63 ngày nếu tính cả hai đầu; 0 chỉ xem một ngày.',
  },
  {
    tag: 'MAX_BATCH_CAPACITY',
    value: '100000',
    module: 'admin',
    description:
      'Số suất lớn nhất được nhập khi tạo/sửa sức chứa một đợt cấp RFID. Để trống sức chứa vẫn là không giới hạn; không giảm dưới số suất đã nhận.',
  },
  {
    tag: 'RFID_NOTE_MAX_LENGTH',
    value: '300',
    module: 'admin',
    description:
      'Số ký tự tối đa của ghi chú đăng ký thẻ, báo mất và lý do từ chối cấp RFID. Kiểm tra trước khi bỏ khoảng trắng đầu/cuối; ký tự Unicode được đếm như validation hiện tại.',
  },
  {
    tag: 'MAX_SERVICE_PACKAGE_PRICE',
    value: '100000000',
    module: 'admin',
    description:
      'Giá bán tối đa khi tạo/sửa giá gói dịch vụ, đơn vị đồng. Giá là số nguyên không âm; không đổi giá lịch sử của gói đã mua.',
  },
  {
    tag: 'MAX_SERVICE_PACKAGE_DURATION_DAYS',
    value: '366',
    module: 'admin',
    description:
      'Số ngày hiệu lực tối đa khi tạo/sửa thời hạn gói dịch vụ. Nhập số ngày nguyên dương; không thay hạn của các lượt mua đã có.',
  },
];
export class SeedAdminRuntimeParameters1770000000032 implements MigrationInterface {
  name = 'SeedAdminRuntimeParameters1770000000032';
  async up(runner: QueryRunner): Promise<void> {
    await insertRuntimeParameters(runner, ADMIN_PARAMETER_SEEDS);
  }
  async down(): Promise<void> {
    /* Preserve administrator-edited configuration when reverting code. */
  }
}
