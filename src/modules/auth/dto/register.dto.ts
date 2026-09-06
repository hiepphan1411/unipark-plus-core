import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, MinLength } from 'class-validator';

export class RegisterDto {
  @ApiProperty({
    example: 'student@iuh.edu.vn',
    description: 'Email dùng để đăng nhập và nhận OTP xác thực tài khoản.',
  })
  @IsEmail()
  email!: string;

  @ApiProperty({
    example: 'Passw0rd!23',
    description: 'Mật khẩu đăng nhập, tối thiểu 8 ký tự.',
    minLength: 8,
  })
  @IsString()
  @MinLength(8)
  password!: string;

  @ApiPropertyOptional({
    example: 'Nguyễn Văn A',
    description: 'Họ tên đầy đủ (tùy chọn).',
  })
  @IsOptional()
  @IsString()
  fullName?: string;

  @ApiPropertyOptional({
    example: '0912345678',
    description: 'Số điện thoại liên hệ (tùy chọn).',
  })
  @IsOptional()
  @IsString()
  phoneNumber?: string;
}
