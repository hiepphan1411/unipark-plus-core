import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Gender, OTP_PATTERN } from '../util/auth.constants';
import { UserResponseDto } from './user-response.dto';
import { LoginStatus } from '../util/auth.constants';

/** Bước 1: khai thông tin cá nhân, hệ thống gửi OTP tạo tài khoản qua email. */
export class StartRegistrationDto {
  @ApiProperty({
    example: 'an.nguyen@student.iuh.edu.vn',
    description: 'Email trường dùng để nhận OTP và đăng nhập về sau.',
  })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'Nguyễn Văn An', description: 'Họ và tên đầy đủ.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  fullName!: string;

  @ApiProperty({ enum: Gender, example: Gender.MALE })
  @IsEnum(Gender)
  gender!: Gender;

  @ApiProperty({
    example: '2004-05-17',
    description: 'Ngày sinh dạng YYYY-MM-DD.',
  })
  @IsDateString()
  dateOfBirth!: string;

  @ApiPropertyOptional({
    example: '0912345678',
    description: 'Số điện thoại liên hệ (tùy chọn).',
  })
  @IsOptional()
  @IsString()
  phoneNumber?: string;
}

export class StartRegistrationResponseDto {
  @ApiProperty({ example: 'an***en@student.iuh.edu.vn' })
  maskedEmail!: string;

  @ApiProperty({ example: 10, description: 'Số phút OTP còn hiệu lực.' })
  expiresInMinutes!: number;
}

/** Bước 2: xác thực OTP, nhận vé tạm để đặt mật khẩu. */
export class VerifyRegistrationOtpDto {
  @ApiProperty({ example: 'an.nguyen@student.iuh.edu.vn' })
  @IsEmail()
  email!: string;

  @ApiProperty({
    example: '482913',
    description: 'Mã OTP 6 chữ số trong email tạo tài khoản.',
    minLength: 6,
    maxLength: 6,
  })
  @IsString()
  @Matches(OTP_PATTERN, { message: 'OTP phải gồm đúng 6 chữ số' })
  otp!: string;
}

export class VerifyRegistrationOtpResponseDto {
  @ApiProperty({
    example: 'd7c9e1b2-3456-4a5b-8c6d-abcdef654321',
    description:
      'Vé tạm (15 phút) cho phép đặt mật khẩu ở bước kế tiếp mà không phải nhập lại OTP.',
  })
  registrationToken!: string;
}

/** Bước 3: đặt mật khẩu, hoàn tất đăng ký và đăng nhập luôn. */
export class CompleteRegistrationDto {
  @ApiProperty({
    example: 'd7c9e1b2-3456-4a5b-8c6d-abcdef654321',
    description: 'registrationToken nhận được sau khi xác thực OTP.',
  })
  @IsString()
  @IsUUID()
  registrationToken!: string;

  @ApiProperty({
    example: 'Passw0rd!23',
    description: 'Mật khẩu đăng nhập, tối thiểu 8 ký tự.',
    minLength: 8,
  })
  @IsString()
  @MinLength(8)
  password!: string;

  @ApiProperty({
    example: 'e4b1c2a0-6f3a-4c1a-9e3a-1a2b3c4d5e6f',
    description:
      'UUID thiết bị, được ghi nhận tin cậy ngay để người dùng vào thẳng app sau khi đăng ký.',
  })
  @IsString()
  @IsNotEmpty()
  deviceFingerprint!: string;

  @ApiPropertyOptional({ example: 'iPhone 15 của An' })
  @IsOptional()
  @IsString()
  deviceName?: string;
}

/**
 * Kết quả của những luồng kết thúc bằng việc đăng nhập luôn:
 * hoàn tất đăng ký và đặt lại mật khẩu.
 */
export class AuthSessionResponseDto {
  @ApiProperty({ enum: LoginStatus, example: LoginStatus.SUCCESS })
  status!: LoginStatus;

  @ApiProperty({ type: UserResponseDto })
  user!: UserResponseDto;

  @ApiProperty({ example: 'eyJhbGciOiJIUzI1NiIs...' })
  accessToken!: string;

  @ApiProperty({ example: 'eyJhbGciOiJIUzI1NiIs...' })
  refreshToken!: string;
}
