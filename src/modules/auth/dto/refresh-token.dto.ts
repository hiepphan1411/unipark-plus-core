import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class RefreshTokenDto {
  @ApiPropertyOptional({
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
    description:
      'Refresh token - có thể bỏ trống nếu client gửi kèm qua cookie httpOnly ' +
      '(refresh_token), khi đó server tự đọc từ cookie thay vì body.',
  })
  @IsOptional()
  @IsString()
  refreshToken?: string;
}
