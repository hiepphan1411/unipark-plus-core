import { ApiProperty } from '@nestjs/swagger';

/**
 * Số chỗ của bãi theo dữ liệu BE - cùng 1 payload cho REST GET /vehicle-checkin/slots, MQTT
 * retained 'unipark/parking/slots' (LED 4 số trên ESP32) và WebSocket 'gate:slots'.
 */
export class ParkingSlotStatusDto {
  @ApiProperty({
    example: 5,
    description: 'Sức chứa - cấu hình hệ thống parking.totalSlots.',
  })
  totalSlots!: number;

  @ApiProperty({
    example: 2,
    description:
      'Xe còn trong bãi: phiên đang gửi + phiên chờ khách vãng lai chuyển khoản SePay.',
  })
  occupiedSlots!: number;

  @ApiProperty({
    example: 3,
    description: 'Chỗ trống = totalSlots - occupiedSlots (không âm).',
  })
  availableSlots!: number;
}
