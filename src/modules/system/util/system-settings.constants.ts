export type SettingGroup = 'parking' | 'reputation';

export interface SettingDefinition {
  key: string;
  group: SettingGroup;
  label: string;
  description: string;
  unit: string;
  defaultValue: number;
  min: number;
  max: number;
}

// Danh mục cấu hình DUY NHẤT - thêm key mới chỉ cần thêm 1 dòng ở đây, API/validate tự theo
export const SETTING_DEFINITIONS = [
  {
    key: 'parking.totalSlots',
    group: 'parking',
    label: 'Tổng số chỗ đỗ',
    description: 'Sức chứa toàn bãi - dùng tính số chỗ trống trên dashboard',
    unit: 'chỗ',
    defaultValue: 500,
    min: 1,
    max: 100000,
  },
  {
    key: 'parking.hourlyRateMotorbike',
    group: 'parking',
    label: 'Giá gửi xe máy theo giờ',
    description: 'Áp dụng cho SV/GV không có gói tháng',
    unit: 'đ/giờ',
    defaultValue: 2000,
    min: 0,
    max: 1000000,
  },
  {
    key: 'parking.hourlyRateCar',
    group: 'parking',
    label: 'Giá gửi ô tô theo giờ',
    description: 'Áp dụng cho SV/GV không có gói tháng',
    unit: 'đ/giờ',
    defaultValue: 10000,
    min: 0,
    max: 1000000,
  },
  {
    key: 'parking.guestFee',
    group: 'parking',
    label: 'Phí khách vãng lai',
    description: 'Thu một lần mỗi lượt gửi của khách không có tài khoản',
    unit: 'đ/lượt',
    defaultValue: 5000,
    min: 0,
    max: 1000000,
  },
  {
    key: 'reputation.initialPoints',
    group: 'reputation',
    label: 'Điểm uy tín ban đầu',
    description: 'Điểm cấp cho tài khoản mới đăng ký',
    unit: 'điểm',
    defaultValue: 100,
    min: 0,
    max: 1000,
  },
  {
    key: 'reputation.warningThreshold',
    group: 'reputation',
    label: 'Ngưỡng cảnh báo uy tín',
    description:
      'Dưới ngưỡng này tài khoản bị đánh dấu cần theo dõi trên màn quản trị',
    unit: 'điểm',
    defaultValue: 50,
    min: 0,
    max: 1000,
  },
] as const satisfies readonly SettingDefinition[];

export type SettingKey = (typeof SETTING_DEFINITIONS)[number]['key'];

export enum SystemSettingsErrorMessage {
  UNKNOWN_KEY = 'Khóa cấu hình không tồn tại',
  OUT_OF_RANGE = 'Giá trị cấu hình nằm ngoài khoảng cho phép',
}

export const SETTINGS_AUDIT_CONTEXT = 'Settings';
