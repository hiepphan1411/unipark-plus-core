import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';
import { ParkingSessionResponseDto } from './create-parking-session.dto';

export class CardCheckinDto {
  @ApiProperty({
    example: 'A1B2C3D4',
    description: 'UID thẻ RFID quẹt tại cổng vào.',
  })
  @IsString()
  cardUid!: string;
}

export class CardCheckinResponseDto extends ParkingSessionResponseDto {
  @ApiProperty({
    example: '51H-123.45',
    description: 'Biển số đã đăng ký khớp với biển số AI nhận diện được.',
  })
  registeredPlate!: string;
}
