import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MinLength,
} from 'class-validator';
import { OTP_PATTERN } from '../util/auth.constants';

/** Bước 2: chọn tài khoản vừa tìm được và yêu cầu gửi OTP. */
export class RequestPasswordResetOtpDto {
  @ApiProperty({
    example: 'c3b1a2f0-1234-4a5b-8c6d-abcdef123456',
    description: 'accountRef lấy từ POST /auth/account-lookup.',
  })
  @IsString()
  @IsUUID()
  accountRef!: string;
}

export class OtpSentResponseDto {
  @ApiProperty({
    example: 'an***en@student.iuh.edu.vn',
    description: 'Email (đã che) mà OTP vừa được gửi tới.',
  })
  maskedEmail!: string;

  @ApiProperty({ example: 10, description: 'Số phút OTP còn hiệu lực.' })
  expiresInMinutes!: number;
}

/** Bước 3: nhập OTP + mật khẩu mới, xong là đăng nhập luôn. */
export class CompletePasswordResetDto {
  @ApiProperty({
    example: 'c3b1a2f0-1234-4a5b-8c6d-abcdef123456',
    description: 'accountRef của tài khoản đã chọn.',
  })
  @IsString()
  @IsUUID()
  accountRef!: string;

  @ApiProperty({
    example: '482913',
    description: 'Mã OTP 6 chữ số vừa nhận qua email.',
    minLength: 6,
    maxLength: 6,
  })
  @IsString()
  @Matches(OTP_PATTERN, { message: 'OTP phải gồm đúng 6 chữ số' })
  otp!: string;

  @ApiProperty({
    example: 'NewPassw0rd!23',
    description: 'Mật khẩu mới, tối thiểu 8 ký tự.',
    minLength: 8,
  })
  @IsString()
  @MinLength(8)
  newPassword!: string;

  @ApiProperty({
    example: 'e4b1c2a0-6f3a-4c1a-9e3a-1a2b3c4d5e6f',
    description:
      'UUID thiết bị. Thiết bị được ghi nhận tin cậy ngay vì người dùng vừa chứng minh quyền ' +
      'sở hữu email qua OTP - nhờ vậy không phải nhập OTP lần hai ngay sau khi đổi mật khẩu.',
  })
  @IsString()
  @IsNotEmpty()
  deviceFingerprint!: string;

  @ApiPropertyOptional({
    example: 'iPhone 15 của An',
    description: 'Tên hiển thị của thiết bị (tùy chọn).',
  })
  @IsOptional()
  @IsString()
  deviceName?: string;
}
