import { ApiProperty } from '@nestjs/swagger';

export class GateConfigResponseDto {
  @ApiProperty({
    example: 15,
    description: 'Ngưỡng khoảng cách (cm) HC-SR04 coi là có xe dưới cảm biến.',
  })
  distanceThresholdCm!: number;

  @ApiProperty({
    example: 15000,
    description:
      'Thời gian tối đa (ms) giữ barrier mở trước khi tự đóng an toàn.',
  })
  barrierSafetyTimeoutMs!: number;

  @ApiProperty({
    example: 30000,
    description:
      'Thời gian tối đa (ms) ESP32 chờ lệnh OPEN từ backend sau khi quẹt thẻ.',
  })
  waitForBackendTimeoutMs!: number;

  @ApiProperty({
    example: 5000,
    description:
      'Thời gian chờ (ms) sau khi cảm biến hết bị che mới thực sự đóng barrier.',
  })
  barrierCloseDelayMs!: number;
}
