import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @ApiProperty({ example: 'Passw0rd!23', description: 'Mật khẩu hiện tại.' })
  @IsString()
  currentPassword!: string;

  @ApiProperty({
    example: 'NewPassw0rd!23',
    description: 'Mật khẩu mới, tối thiểu 8 ký tự.',
    minLength: 8,
  })
  @IsString()
  @MinLength(8)
  newPassword!: string;
}
