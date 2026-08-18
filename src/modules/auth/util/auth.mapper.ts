import { User } from '../data-access/user.entity';
import { UserResponseDto } from '../dto/user-response.dto';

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
    createdAt: user.createdAt,
  };
}
