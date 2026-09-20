import { User } from '../data-access/user.entity';
import { UserResponseDto } from '../dto/user-response.dto';
import { TrustedDevice } from '../data-access/trusted-device.entity';
import { TrustedDeviceResponseDto } from '../dto/trusted-device-response.dto';
import { AccountSearchResultDto } from '../dto/account-search-result.dto';

export function toAccountSearchResultDto(user: User): AccountSearchResultDto {
  return {
    id: user.id,
    userIdNumber: user.userIdNumber,
    fullName: user.fullName,
    email: user.email,
    phoneNumber: user.phoneNumber,
    role: user.role,
  };
}

export function toUserResponseDto(user: User): UserResponseDto {
  return {
    id: user.id,
    userIdNumber: user.userIdNumber,
    email: user.email,
    role: user.role,
    status: user.status,
    fullName: user.fullName,
    phoneNumber: user.phoneNumber,
    gender: user.gender,
    dateOfBirth: user.dateOfBirth,
    reputationPoint: user.reputationPoint,
    emailVerified: user.emailVerified,
    createdAt: user.createdAt,
  };
}

export function toTrustedDeviceResponseDto(
  device: TrustedDevice,
): TrustedDeviceResponseDto {
  return {
    id: device.id,
    deviceName: device.deviceName,
    lastUsedAt: device.lastUsedAt,
    createdAt: device.createdAt,
  };
}

/**
 * Che bớt phần định danh của email trước khi trả về cho client:
 * 'an.nguyen@student.iuh.edu.vn' -> 'an***en@student.iuh.edu.vn'.
 * Dùng ở màn "chọn tài khoản" của luồng quên mật khẩu - đủ để người dùng nhận ra
 * email của mình nhưng không in nguyên địa chỉ ra màn hình.
 */
export function maskEmail(email: string): string {
  const [localPart, domain] = email.split('@');
  if (!domain) {
    return email;
  }
  if (localPart.length <= 2) {
    return `${localPart[0]}***@${domain}`;
  }
  const head = localPart.slice(0, 2);
  const tail = localPart.slice(-2);
  return `${head}***${tail}@${domain}`;
}
