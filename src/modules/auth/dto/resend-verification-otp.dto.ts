import { ApiProperty } from '@nestjs/swagger';
import { IsEmail } from 'class-validator';

export class ResendVerificationOtpDto {
  @ApiProperty({
    example: 'student@iuh.edu.vn',
    description: 'Email chưa xác thực, cần gửi lại OTP.',
  })
  @IsEmail()
  email!: string;
}
