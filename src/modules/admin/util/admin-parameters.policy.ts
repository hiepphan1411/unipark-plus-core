import {
  defineRuntimePolicy,
  numberParameter,
  PolicyValues,
} from '../../system/util/runtime-parameter.policy';
import {
  ACCOUNT_SEARCH_LIMIT,
  MAX_SHIFT_REPEAT_WEEKS,
} from './admin.constants';
import {
  LOW_REPUTATION_LIMIT,
  MAX_CUSTOM_RANGE_DAYS,
  PENDING_REVIEWS_LIMIT,
  RECENT_SESSIONS_LIMIT,
} from '../../dashboard/util/dashboard.constants';
import { MAX_BATCH_CAPACITY } from '../../rfid-card/dto/rfid-card-issuance.dto';
import { RFID_NOTE_MAX_LENGTH } from '../../rfid-card/dto/my-rfid-card.dto';

const number = (
  tag: string,
  defaultValue: number,
  min: number,
  description: string,
  max = 2_147_483_647,
) =>
  numberParameter({
    tag,
    module: 'admin',
    defaultValue,
    min,
    max,
    description,
  });

export const ADMIN_POLICY = defineRuntimePolicy({
  maxCustomRangeDays: number(
    'MAX_CUSTOM_RANGE_DAYS',
    MAX_CUSTOM_RANGE_DAYS,
    1,
    'Số ngày tối đa của khoảng thời gian tùy chọn trên dashboard, tính cả ngày đầu và ngày cuối. Không thay các lựa chọn nhanh 7/30/90 ngày.',
  ),
  maxReportDays: number(
    'MAX_REPORT_DAYS',
    366,
    1,
    'Số ngày tối đa cho một lần lập báo cáo quản trị, tính cả ngày bắt đầu và ngày kết thúc. Ví dụ 01/11 đến 03/11 là 3 ngày.',
  ),
  lowReputationLimit: number(
    'LOW_REPUTATION_LIMIT',
    LOW_REPUTATION_LIMIT,
    1,
    'Số tài khoản tối đa hiển thị trong danh sách uy tín thấp trên dashboard quản trị; không phải ngưỡng điểm uy tín.',
  ),
  recentSessionsLimit: number(
    'RECENT_SESSIONS_LIMIT',
    RECENT_SESSIONS_LIMIT,
    1,
    'Số phiên gửi xe gần nhất hiển thị trên dashboard bảo vệ; không giới hạn lịch sử phiên lưu trong hệ thống.',
  ),
  pendingReviewsLimit: number(
    'PENDING_REVIEWS_LIMIT',
    PENDING_REVIEWS_LIMIT,
    1,
    'Số phiên chờ kiểm tra tối đa trong danh sách dashboard bảo vệ; không thay tổng số phiên chờ xử lý.',
  ),
  accountSearchLimit: number(
    'ACCOUNT_SEARCH_LIMIT',
    ACCOUNT_SEARCH_LIMIT,
    1,
    'Số tài khoản tối đa trả về mỗi lần tìm kiếm nhanh trong quản trị người dùng. Không thay kích thước phân trang danh sách người dùng.',
  ),
  userAccountSearchLimit: number(
    'USER_ACCOUNT_SEARCH_LIMIT',
    20,
    1,
    'Số kết quả mặc định khi tìm tài khoản đang hoạt động để gán thẻ RFID. Nếu lời gọi nội bộ truyền giới hạn riêng thì ưu tiên giới hạn đó.',
  ),
  maxShiftRepeatWeeks: number(
    'MAX_SHIFT_REPEAT_WEEKS',
    MAX_SHIFT_REPEAT_WEEKS,
    0,
    'Số tuần lặp thêm tối đa khi tạo lịch trực hằng tuần; 0 chỉ tạo ca gốc. Số tuần được làm tròn xuống như luồng hiện tại, không đổi kiểm tra trùng ca/nghỉ phép.',
  ),
  maxShiftQueryDays: number(
    'MAX_SHIFT_QUERY_DAYS',
    62,
    0,
    'Chênh lệch tối đa giữa ngày cuối và ngày đầu khi xem lịch trực. Giá trị 62 cho phép xem 63 ngày lịch nếu tính cả hai đầu; 0 chỉ xem một ngày.',
  ),
  maxBatchCapacity: number(
    'MAX_BATCH_CAPACITY',
    MAX_BATCH_CAPACITY,
    1,
    'Số suất lớn nhất được nhập khi tạo hoặc sửa sức chứa một đợt cấp RFID. Để trống sức chứa của đợt vẫn là không giới hạn; không được giảm dưới số suất đã nhận.',
  ),
  rfidNoteMaxLength: number(
    'RFID_NOTE_MAX_LENGTH',
    RFID_NOTE_MAX_LENGTH,
    1,
    'Số ký tự tối đa của ghi chú đăng ký thẻ, ghi chú báo mất và lý do từ chối cấp RFID. Kiểm tra trước khi bỏ khoảng trắng đầu/cuối; ký tự Unicode được đếm như validation hiện tại.',
  ),
  maxServicePackagePrice: number(
    'MAX_SERVICE_PACKAGE_PRICE',
    100_000_000,
    0,
    'Giá bán tối đa được nhập khi tạo hoặc sửa giá gói dịch vụ, đơn vị đồng. Giá vẫn là số nguyên không âm; không đổi giá lịch sử của gói đã mua.',
    9_999_999_999_999,
  ),
  maxServicePackageDurationDays: number(
    'MAX_SERVICE_PACKAGE_DURATION_DAYS',
    366,
    1,
    'Thời hạn tối đa được nhập khi tạo hoặc sửa số ngày hiệu lực của gói dịch vụ. Nhập số ngày nguyên dương; không thay hạn của các lượt mua đã có.',
  ),
});

export type AdminPolicyValues = PolicyValues<typeof ADMIN_POLICY.definitions>;
