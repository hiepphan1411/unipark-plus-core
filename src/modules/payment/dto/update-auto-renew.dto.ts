import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

export class UpdateAutoRenewDto {
  @ApiProperty({
    example: false,
    description: 'false = hết hạn thì thôi, không tự trừ ví mua lại gói.',
  })
  @IsBoolean()
  autoRenew!: boolean;
}
