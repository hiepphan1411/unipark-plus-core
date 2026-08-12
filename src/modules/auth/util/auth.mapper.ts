import { User } from '../data-access/user.entity';
import { UserResponseDto } from '../dto/user-response.dto';

export function toUserResponseDto(user: User): UserResponseDto {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    hoTen: user.hoTen,
    soDienThoai: user.soDienThoai,
    diemUyTin: user.diemUyTin,
    createdAt: user.createdAt,
  };
}
