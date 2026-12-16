import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { PaymentMethod } from '../../payment/util/payment.constants';
import { CheckoutPaymentMethod } from '../util/vehicle-checkin.constants';
import type { DevFlowEvent } from './dev-parking-flow.dto';

export type WalkInDirection = 'entry' | 'exit';
export type WalkInTrigger = 'WEB' | 'BUTTON';

export class WalkInStartResponseDto {
  @ApiProperty({
    example: 'walkin-entry-lx9a2-3f1c',
    description:
      'Lọc sự kiện walkin:* trên WebSocket /ws/gate-monitor theo runId này.',
  })
  runId!: string;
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

export class GuestCashPaymentResponseDto {
  @ApiProperty({ example: '1024' })
  sessionId!: string;

  @ApiProperty({ example: 3000 })
  amount!: number;

  @ApiPropertyOptional({ example: 'UPK1A2B3C', nullable: true })
  referenceCode!: string | null;
}

export class GuestPaymentHintDto {
  @ApiPropertyOptional({
    enum: PaymentMethod,
    nullable: true,
    description:
      'Cách trả của lần gửi gần nhất cùng biển số, null nếu chưa từng gửi.',
  })
  method!: PaymentMethod | null;
}

export enum FaceAccessReason {
  COMPLAINT = 'complaint',
  FACE_MISMATCH = 'face_mismatch',
  INCIDENT = 'incident',
  AUDIT = 'audit',
}

/** gate: ảnh khuôn mặt của lượt vãng lai trên màn cổng; history: ảnh camera trong Lượt gửi xe. */
export type FaceAccessSource = 'gate' | 'history';

export class FaceImageAccessDto {
  @ApiPropertyOptional({
    enum: ['gate', 'history'],
    description: 'Mặc định gate. history = ảnh lúc vào/ra trong màn Lượt gửi xe.',
  })
  @IsOptional()
  @IsIn(['gate', 'history'])
  source?: FaceAccessSource;

  @ApiPropertyOptional({
    example: 'walkin-exit-lx9a2-3f1c',
    description: 'Bắt buộc khi source=gate.',
  })
  @ValidateIf((dto: FaceImageAccessDto) => dto.source !== 'history')
  @IsString()
  @MaxLength(80)
  runId?: string;

  @ApiPropertyOptional({ example: '5b1f0c1e-0a4e-4c55-9d6f-1f2a3b4c5d6e' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  sessionId?: string;

  @ApiProperty({ enum: ['entry', 'exit'] })
  @IsIn(['entry', 'exit'])
  direction!: WalkInDirection;

  @ApiProperty({ enum: FaceAccessReason })
  @IsEnum(FaceAccessReason)
  reason!: FaceAccessReason;
}

export class FaceImageAccessResponseDto {
  @ApiProperty({ example: '2026-12-12T08:30:00.000Z' })
  viewedAt!: string;
}

export class FaceImageAccessLogDto {
  @ApiProperty({ example: 12 })
  id!: number;

  @ApiProperty({ example: '2026-12-12T08:30:00.000Z' })
  time!: Date;

  @ApiProperty({
    example: 'Phiên 5b1f... | cổng ra | lý do: Khuôn mặt không khớp',
  })
  message!: string;

  @ApiPropertyOptional({ type: Number, nullable: true })
  userId!: number | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  userName!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  ipAddress!: string | null;
}
