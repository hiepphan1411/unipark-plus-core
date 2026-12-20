import { Injectable, Logger } from '@nestjs/common';
import { usablePlate } from '../../../common/utils/plate-reading';
import { ParkingViolationRepository } from '../data-access/parking-violation.repository';
import type { MonitorZone } from '../data-access/monitor-zone.entity';
import {
  type PlateReading,
  rankCandidates,
  type ScoredCandidate,
  votePlate,
} from '../util/identify.util';
import {
  type MonitorRules,
  PLATE_CAPTURE_GAP_MS,
  PLATE_CAPTURE_SHOTS,
} from '../util/parking-monitor.constants';
import type { Track } from '../util/tracker.util';
import {
  ParkingAiClient,
  SurveillanceCameraClient,
} from './surveillance-clients.service';

export interface IdentifyResult {
  plateText: string | null;
  plateConfidence: number;
  plateImage: string | null;
  candidates: ScoredCandidate[];
  // Chỉ có khi đủ chắc (điểm cao và cách biệt rõ với ứng viên thứ 2)
  chosen: ScoredCandidate | null;
  confidence: number | null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

@Injectable()
export class OwnerIdentifierService {
  private readonly logger = new Logger(OwnerIdentifierService.name);

  constructor(
    private readonly camera: SurveillanceCameraClient,
    private readonly ai: ParkingAiClient,
    private readonly violations: ParkingViolationRepository,
  ) {}

  /**
   * Chụp UXGA vài lần → cắt đúng xe → đọc biển số → bỏ phiếu → so với TẬP ĐÓNG xe đang trong bãi
   * (kết hợp thời điểm vào cổng). Không chắc thì để bảo vệ chọn, không tự trừ điểm.
   */
  async identify(
    zone: MonitorZone,
    track: Track,
    rules: MonitorRules,
    fallbackImage: Buffer,
    lowLight: boolean,
  ): Promise<IdentifyResult> {
    const readings: PlateReading[] = [];
    let plateImage: string | null = null;
    const captureUrl = zone.camera?.ipCamera ?? null;

    for (let shot = 0; shot < PLATE_CAPTURE_SHOTS; shot++) {
      let image: Buffer | null = null;
      if (captureUrl) {
        image = await this.camera
          .capture(captureUrl, 'uxga', lowLight)
          .catch(() => null);
      }
      // Camera không chụp được UXGA thì vẫn thử đọc trên ảnh SVGA vừa phân tích (1 lần)
      if (!image) {
        if (shot > 0) break;
        image = fallbackImage;
      }
      try {
        const result = await this.ai.recognizePlate(image, track.bboxNorm);
        if (usablePlate(result, 0)) {
          readings.push({
            text: result.plate_text,
            confidence: result.confidence,
          });
          plateImage ??= result.annotated_image;
        } else {
          readings.push({ text: null, confidence: 0 });
        }
      } catch (error) {
        this.logger.warn(`Đọc biển số thất bại: ${(error as Error).message}`);
      }
      if (shot < PLATE_CAPTURE_SHOTS - 1) await sleep(PLATE_CAPTURE_GAP_MS);
    }

    const vote = votePlate(readings);
    const candidates = rankCandidates(
      vote.text,
      await this.violations.findOpenSessions(),
      track.firstSeenAt,
    ).slice(0, 5);
    const [top, second] = candidates;
    const confident =
      top !== undefined &&
      top.score >= rules.identifyMinScore &&
      (second === undefined ||
        top.score - second.score >= rules.identifyMargin);

    return {
      plateText: vote.text,
      plateConfidence: vote.confidence,
      plateImage,
      candidates,
      chosen: confident ? top : null,
      confidence: top?.score ?? null,
    };
  }
}
