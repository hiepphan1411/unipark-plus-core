import { Injectable } from '@nestjs/common';
import { SystemService } from '../../system/feature/system/system.service';
import {
  FaceAccessReason,
  FaceImageAccessDto,
  FaceImageAccessLogDto,
  FaceImageAccessResponseDto,
} from '../dto/walk-in.dto';
import { FACE_IMAGE_ACCESS_LOG_CONTEXT } from '../util/vehicle-checkin.constants';

const REASON_LABELS: Record<FaceAccessReason, string> = {
  [FaceAccessReason.COMPLAINT]: 'Khách khiếu nại',
  [FaceAccessReason.FACE_MISMATCH]: 'Khuôn mặt không khớp',
  [FaceAccessReason.INCIDENT]: 'Xử lý sự cố',
};

@Injectable()
export class FaceAccessLogService {
  constructor(private readonly systemService: SystemService) {}

  async record(
    dto: FaceImageAccessDto,
    userId: number,
    ipAddress: string | null,
  ): Promise<FaceImageAccessResponseDto> {
    const viewedAt = new Date().toISOString();
    await this.systemService.recordOrThrow({
      context: FACE_IMAGE_ACCESS_LOG_CONTEXT,
      message: [
        `Phiên ${dto.sessionId ?? '-'}`,
        `lượt ${dto.runId}`,
        dto.direction === 'entry' ? 'cổng vào' : 'cổng ra',
        `lý do: ${REASON_LABELS[dto.reason]}`,
      ].join(' | '),
      userId,
      ipAddress,
    });
    return { viewedAt };
  }

  list(): Promise<FaceImageAccessLogDto[]> {
    return this.systemService.getLogsByContext(FACE_IMAGE_ACCESS_LOG_CONTEXT);
  }
}
