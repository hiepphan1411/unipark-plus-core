import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, Matches } from 'class-validator';
import { OTP_PATTERN } from '../util/auth.constants';

export class VerifyEmailDto {
  @ApiProperty({
    example: 'student@iuh.edu.vn',
    description: 'Email cần xác thực.',
  })
  @IsEmail()
  email!: string;

  @ApiProperty({
    example: '482913',
    description: 'Mã OTP 6 chữ số nhận được qua email đăng ký.',
    minLength: 6,
    maxLength: 6,
  })
  @IsString()
  @Matches(OTP_PATTERN, { message: 'OTP phải gồm đúng 6 chữ số' })
  otp!: string;
}
