import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class SearchAccountsQueryDto {
  @ApiProperty({
    example: 'Nguyen Van An',
    description:
      'Tìm tương đối theo họ tên, email hoặc số điện thoại (1 từ khoá duy nhất).',
    minLength: 2,
  })
  @IsString()
  @MinLength(2)
  q!: string;
}
