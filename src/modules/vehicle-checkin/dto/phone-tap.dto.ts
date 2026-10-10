import { ApiProperty } from '@nestjs/swagger';
import {
  CheckoutPaymentMethod,
  PhoneTapOutcome,
} from '../util/vehicle-checkin.constants';
import type { GateDirection } from './gate-monitor-event.dto';

export class PhoneTapArmResponseDto {
  @ApiProperty({
    example: '3f9a1c07b2d4e8169a0b7c55d1e2f034',
    description:
      'Mã lượt chạm (16 byte, hex). App đưa mã này cho đầu đọc RFID qua thẻ giả lập (HCE); ' +
      'dùng được MỘT lần.',
  })
  token!: string;

  @ApiProperty({ example: '2026-10-10T08:01:00.000Z' })
  expiresAt!: string;

  @ApiProperty({ example: 60 })
  ttlSeconds!: number;

  @ApiProperty({
    example: 'F0554E495041524B',
    description: 'Mã ứng dụng UniPark+ mà đầu đọc gọi tới (ISO 7816 AID).',
  })
  aid!: string;
}

export class PhoneTapSessionDto {
  @ApiProperty({ example: '7b1e4c1a-2f0d-4f7e-9a51-0c3c1f8e2d10' })
  id!: string;

  @ApiProperty({ example: '59X1-123.45', description: 'Biển số lúc vào.' })
  plate!: string;

  @ApiProperty({ example: '2026-10-10T08:05:00.000Z' })
  entryTime!: string;

  @ApiProperty({ example: '2026-10-10T11:20:00.000Z', nullable: true })
  exitTime!: string | null;

  @ApiProperty({ example: 195, nullable: true })
  durationMinutes!: number | null;

  @ApiProperty({
    example: '6000.00',
    nullable: true,
    description: 'Phí của lượt gửi (chỉ có khi ra).',
  })
  fee!: string | null;

  @ApiProperty({
    enum: CheckoutPaymentMethod,
    nullable: true,
    description: 'Cách thanh toán khi ra: gói tháng, trừ ví hoặc ghi nợ.',
  })
  paymentMethod!: CheckoutPaymentMethod | null;

  @ApiProperty({ example: false })
  coveredByPackage!: boolean;
}

export class PhoneTapResultDto {
  @ApiProperty({
    enum: PhoneTapOutcome,
    example: PhoneTapOutcome.MATCHED,
    description:
      'MATCHED: barrier đang mở. LOT_FULL: bãi hết chỗ. ALREADY_PARKED: tài khoản đang có xe ' +
      'trong bãi. NO_REGISTERED_VEHICLE: chưa khai báo xe. SESSION_NOT_FOUND: không có xe đang ' +
      'gửi. CAMERA_ERROR / AI_LOW_CONFIDENCE / PLATE_MISMATCH: không xác nhận được biển số - bấm ' +
      'chạm lại; sai từ 3 lần bảo vệ sẽ xác nhận giúp. ACCOUNT_INVALID: tài khoản bị khoá. ' +
      'SYSTEM_ERROR: lỗi hệ thống.',
  })
  outcome!: PhoneTapOutcome;

  @ApiProperty({ enum: ['entry', 'exit'], example: 'entry' })
  direction!: GateDirection;

  @ApiProperty({
    example: 0,
    description: 'Số lần nhận diện biển số thất bại liên tiếp của lượt này.',
  })
  attemptCount!: number;

  @ApiProperty({
    example: false,
    description:
      'true khi đã sai từ 3 lần - màn giám sát đã báo bảo vệ xác nhận tay.',
  })
  requiresGuard!: boolean;

  @ApiProperty({
    example: '59X1-123.45',
    nullable: true,
    description: 'Biển số camera đọc được (nếu có).',
  })
  detectedPlate!: string | null;

  @ApiProperty({
    type: PhoneTapSessionDto,
    nullable: true,
    description:
      'Phiên vừa mở (vào), vừa đóng (ra) hoặc phiên đang gửi (ALREADY_PARKED).',
  })
  session!: PhoneTapSessionDto | null;
}

export class PhoneTapStatusDto {
  @ApiProperty({
    enum: ['WAITING', 'PROCESSING', 'DONE'],
    example: 'PROCESSING',
    description:
      'WAITING: chưa chạm đầu đọc. PROCESSING: đầu đọc đã nhận, đang chụp camera + AI. DONE: ' +
      'có kết quả.',
  })
  stage!: 'WAITING' | 'PROCESSING' | 'DONE';

  @ApiProperty({
    enum: ['entry', 'exit'],
    nullable: true,
    description: 'Làn của đầu đọc vừa nhận mã.',
  })
  direction!: GateDirection | null;

  @ApiProperty({
    enum: ['GATE_BUSY'],
    nullable: true,
    description:
      'GATE_BUSY: vừa chạm nhưng làn đang xử lý xe khác - mã vẫn còn, chạm lại sau.',
  })
  notice!: 'GATE_BUSY' | null;

  @ApiProperty({ type: PhoneTapResultDto, nullable: true })
  result!: PhoneTapResultDto | null;
}
