import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class LoginDto {
  @ApiProperty({
    example: 'student@iuh.edu.vn',
    description: 'Email đã đăng ký.',
  })
  @IsString()
  @IsNotEmpty()
  email!: string;

  @ApiProperty({ example: 'Passw0rd!23', description: 'Mật khẩu đăng nhập.' })
  @IsString()
  @IsNotEmpty()
  password!: string;

  @ApiProperty({
    example: 'e4b1c2a0-6f3a-4c1a-9e3a-1a2b3c4d5e6f',
    description:
      'UUID định danh thiết bị, client tự sinh 1 lần duy nhất và lưu lại ' +
      '(SecureStore/localStorage) - KHÔNG sinh mới mỗi lần đăng nhập, nếu không thiết bị sẽ ' +
      'luôn bị coi là "thiết bị mới".',
  })
  @IsString()
  @IsNotEmpty()
  deviceFingerprint!: string;

  @ApiPropertyOptional({
    example: 'Chrome trên Windows',
    description: 'Tên hiển thị của thiết bị (tùy chọn, client tự đặt).',
  })
  @IsOptional()
  @IsString()
  deviceName?: string;
}
