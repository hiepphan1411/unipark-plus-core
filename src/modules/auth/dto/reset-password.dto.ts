import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, Matches, MinLength } from 'class-validator';
import { OTP_PATTERN } from '../util/auth.constants';

export class ResetPasswordDto {
  @ApiProperty({
    example: 'student@iuh.edu.vn',
    description: 'Email đã yêu cầu quên mật khẩu.',
  })
  @IsEmail()
  email!: string;

  @ApiProperty({
    example: '482913',
    description: 'Mã OTP 6 chữ số nhận được qua email quên mật khẩu.',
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
}
