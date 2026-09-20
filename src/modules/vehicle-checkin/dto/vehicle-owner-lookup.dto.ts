import { ApiProperty } from '@nestjs/swagger';
import { RfidCardOwnerInfoDto } from './assign-rfid-card.dto';

export class VehicleOwnerLookupResponseDto {
  @ApiProperty({ example: '51H-123.45' })
  plate!: string;

  @ApiProperty({ example: true })
  exists!: boolean;

  @ApiProperty({ type: RfidCardOwnerInfoDto, nullable: true })
  owner!: RfidCardOwnerInfoDto | null;
}
