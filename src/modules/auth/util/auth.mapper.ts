import { User } from '../data-access/user.entity';
import { UserResponseDto } from '../dto/user-response.dto';
import { TrustedDevice } from '../data-access/trusted-device.entity';
import { TrustedDeviceResponseDto } from '../dto/trusted-device-response.dto';

export function toUserResponseDto(user: User): UserResponseDto {
  return {
    id: user.id,
    userIdNumber: user.userIdNumber,
    email: user.email,
    role: user.role,
    status: user.status,
    fullName: user.fullName,
    phoneNumber: user.phoneNumber,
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
