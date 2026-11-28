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
    key: 'reputation.initialPoints',
    group: 'reputation',
    label: 'Điểm uy tín ban đầu',
    description: 'Điểm cấp cho tài khoản mới đăng ký',
    unit: 'điểm',
    defaultValue: 100,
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
