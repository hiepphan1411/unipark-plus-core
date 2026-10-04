import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { CheckoutPaymentMethod } from '../util/vehicle-checkin.constants';
import type { DevFlowEvent } from './dev-parking-flow.dto';

// ============================================================
// Luồng khách vãng lai: khuôn mặt + biển số thay cho thẻ RFID.
// ============================================================

export type WalkInDirection = 'entry' | 'exit';
export type WalkInTrigger = 'WEB' | 'SENSOR';

export class WalkInStartResponseDto {
  @ApiProperty({
    example: 'walkin-entry-lx9a2-3f1c',
    description:
      'Lọc sự kiện walkin:* trên WebSocket /ws/gate-monitor theo runId này.',
  })
  runId!: string;
}

export class WalkInDetectionDto {
  @ApiProperty({
    example: false,
    description: 'Nhận diện siêu âm đang bật (mặc định tắt).',
  })
  enabled!: boolean;

  @ApiProperty({
    example: 12,
    description: 'Vật dưới khoảng cách này (cm) mới coi là có xe.',
  })
  thresholdCm!: number;

  @ApiProperty({
    example: 3000,
    description:
      'Xe phải đứng yên dưới ngưỡng chừng này ms mà không ai quẹt thẻ mới coi là khách vãng lai.',
  })
  dwellMs!: number;
}

export class UpdateWalkInDetectionDto {
  @ApiProperty({ example: true })
  @IsBoolean()
  enabled!: boolean;
}

export class WalkInCameraDto {
  @ApiProperty({ example: 'FACE_CAM_01' })
  cameraCode!: string;

  @ApiPropertyOptional({
    example: 'http://192.168.1.50/capture',
    nullable: true,
  })
  captureUrl!: string | null;

  @ApiPropertyOptional({
    example: 'http://192.168.1.50:81/stream',
    nullable: true,
    description: 'MJPEG xem trực tiếp - chỉ camera khuôn mặt có.',
  })
  streamUrl!: string | null;
}

export class WalkInConfigResponseDto {
  @ApiPropertyOptional({ type: WalkInCameraDto, nullable: true })
  faceCamera!: WalkInCameraDto | null;

  @ApiPropertyOptional({ type: WalkInCameraDto, nullable: true })
  entryPlateCamera!: WalkInCameraDto | null;

  @ApiPropertyOptional({ type: WalkInCameraDto, nullable: true })
  exitPlateCamera!: WalkInCameraDto | null;

  @ApiProperty({ type: WalkInDetectionDto })
  detection!: WalkInDetectionDto;

  @ApiProperty({
    type: [String],
    example: [],
    description: 'Cổng đang có lượt chạy dở (entry/exit).',
  })
  activeDirections!: WalkInDirection[];
}

/** 'walkin:flow-event' - cùng định dạng tiến trình với trang test luồng để web dùng chung. */
export type WalkInFlowEventPayload = DevFlowEvent & {
  direction: WalkInDirection;
};

export type WalkInOutcome =
  'SUCCESS' | 'AWAITING_PAYMENT' | 'FAILED' | 'CANCELLED';

/** 'walkin:result' - kết quả cuối 1 lượt kèm ảnh minh chứng để web hiện ngay. */
export interface WalkInResultPayload {
  runId: string;
  direction: WalkInDirection;
  outcome: WalkInOutcome;
  message: string;
  plate?: string | null;
  plateImage?: string | null;
  faceImage?: string | null;
  // Lượt ra: ảnh khuôn mặt lúc vào để đặt cạnh ảnh lúc ra
  entryFaceImage?: string | null;
  faceMatchScore?: number | null;
  faceMatchThreshold?: number | null;
  session?: {
    id: string;
    entryTime: string;
    exitTime?: string | null;
    durationMinutes?: number | null;
    feeToBePaid?: number | null;
    paymentMethod?: CheckoutPaymentMethod | null;
    qrCode?: string;
    referenceCode?: string;
    charge?: {
      baseFee: number;
      overnightPenalty: number;
      isOvernight: boolean;
      total: number;
    };
  };
}
