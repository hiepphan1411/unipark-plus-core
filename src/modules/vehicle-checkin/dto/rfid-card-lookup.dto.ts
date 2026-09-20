import { ApiProperty } from '@nestjs/swagger';
import { RfidCardOwnerInfoDto } from './assign-rfid-card.dto';

export class RfidCardLookupResponseDto {
  @ApiProperty({ example: 'A1B2C3D4' })
  cardUid!: string;

  @ApiProperty({
    example: true,
    description: 'false nếu UID này chưa từng được gán (sẽ tạo mới khi gán).',
  })
  exists!: boolean;

  @ApiProperty({ example: true })
  isActive!: boolean;

  @ApiProperty({
    type: RfidCardOwnerInfoDto,
    nullable: true,
    description:
      'null = thẻ đang tự do (chưa tồn tại, hoặc chủ cũ đã bị xoá tài khoản) - có thể gán ngay.',
  })
  owner!: RfidCardOwnerInfoDto | null;
}
