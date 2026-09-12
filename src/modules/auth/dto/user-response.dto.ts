import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Gender, UserRole, UserStatus } from '../util/auth.constants';

// Lưu ý: KHÔNG có pwdHash/tokenVersion - đây là DTO trả về client, không phải entity thật.
export class UserResponseDto {
  @ApiProperty({ example: 1, description: 'ID người dùng.' })
  id!: number;

  @ApiPropertyOptional({
    example: null,
    nullable: true,
    description: 'Mã số sinh viên/giảng viên (nếu có).',
  })
  userIdNumber!: string | null;

  @ApiProperty({ example: 'student@iuh.edu.vn' })
  email!: string;

  @ApiProperty({ enum: UserRole, example: UserRole.STUDENT })
  role!: UserRole;

  @ApiProperty({ enum: UserStatus, example: UserStatus.ACTIVE })
  status!: UserStatus;

  @ApiPropertyOptional({ example: 'Nguyễn Văn A', nullable: true })
  fullName!: string | null;

  @ApiPropertyOptional({ example: '0912345678', nullable: true })
  phoneNumber!: string | null;

  @ApiPropertyOptional({
    enum: Gender,
    example: Gender.MALE,
    nullable: true,
    description: 'Giới tính khai báo lúc đăng ký.',
  })
  gender!: Gender | null;

  @ApiPropertyOptional({
    example: '2004-05-17',
    nullable: true,
    description: 'Ngày sinh dạng YYYY-MM-DD.',
  })
  dateOfBirth!: string | null;

  @ApiProperty({ example: 0, description: 'Điểm uy tín hiện tại.' })
  reputationPoint!: number;

  @ApiProperty({
    example: false,
    description:
      'Đã xác thực email qua OTP hay chưa - chưa xác thực thì không đăng nhập được.',
  })
  emailVerified!: boolean;

  @ApiProperty({ example: '2026-09-01T08:00:00.000Z' })
  createdAt!: Date;
}
