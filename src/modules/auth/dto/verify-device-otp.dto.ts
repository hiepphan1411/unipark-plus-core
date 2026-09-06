import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Matches } from 'class-validator';
import { OTP_PATTERN } from '../util/auth.constants';

export class VerifyDeviceOtpDto {
  @ApiProperty({
    example: 'c3b1a2f0-1234-4a5b-8c6d-abcdef123456',
    description:
      'loginSessionId trả về từ POST /auth/login khi gặp thiết bị mới.',
  })
  @IsString()
  @IsNotEmpty()
  loginSessionId!: string;

  @ApiProperty({
    example: '482913',
    description: 'Mã OTP 6 chữ số nhận được qua email xác thực thiết bị mới.',
    minLength: 6,
    maxLength: 6,
  })
  @IsString()
  @Matches(OTP_PATTERN, { message: 'OTP phải gồm đúng 6 chữ số' })
  otp!: string;
}
