import { ApiProperty } from '@nestjs/swagger';

export class GateCameraDto {
  @ApiProperty({ example: 'b2c1...' })
  id!: string;

  @ApiProperty({ example: 'ENTRY_GATE_CAM_01' })
  cameraCode!: string;

  @ApiProperty({ example: 'http://localhost:9091/capture', nullable: true })
  ipCamera!: string | null;
}

export class GateResponseDto {
  @ApiProperty({ example: 'a1b2...' })
  id!: string;

  @ApiProperty({ example: 'MAIN_GATE' })
  code!: string;

  @ApiProperty({ example: 'Cổng chính' })
  name!: string;

  @ApiProperty({ type: GateCameraDto, nullable: true })
  entryCamera!: GateCameraDto | null;

  @ApiProperty({ type: GateCameraDto, nullable: true })
  exitCamera!: GateCameraDto | null;
}
