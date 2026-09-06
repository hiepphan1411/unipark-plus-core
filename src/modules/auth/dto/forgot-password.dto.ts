import { ApiProperty } from '@nestjs/swagger';
import { IsEmail } from 'class-validator';

export class ForgotPasswordDto {
  @ApiProperty({
    example: 'student@iuh.edu.vn',
    description:
      'Email cần đặt lại mật khẩu (không nhất thiết phải tồn tại trong hệ thống).',
  })
  @IsEmail()
  email!: string;
}
