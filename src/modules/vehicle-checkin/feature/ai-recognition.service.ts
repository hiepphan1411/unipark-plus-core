import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import type { PlateReading } from '../../../common/utils/plate-reading';
import { VehicleCheckinErrorMessage } from '../util/vehicle-checkin.constants';

export interface PlateDetectionInfo {
  bbox: [number, number, number, number];
  confidence: number;
}

export interface PlateRecognitionResult extends PlateReading {
  detection: PlateDetectionInfo | null;
  processing_time_ms: number;
  message: string | null;
  annotated_image: string | null;
}

/** POST /api/v1/face/analyze của AI service (YuNet + SFace, chạy cục bộ). */
export interface FaceAnalysisResult {
  ok: boolean;
  face_count: number;
  reason: string | null;
  score: number | null;
  bbox: [number, number, number, number] | null;
  sharpness: number | null;
  brightness: number | null;
  embedding: number[] | null;
  face_image: string | null;
  annotated_image: string | null;
  processing_time_ms: number;
}

export interface FaceVerifyResult {
  score: number;
  threshold: number;
  matched: boolean;
}

export interface RecognizableImage {
  buffer: Buffer;
  originalname: string;
}

@Injectable()
export class AiRecognitionService {
  private readonly logger = new Logger(AiRecognitionService.name);

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {}

  async recognizePlate(
    image: RecognizableImage,
    timeoutMs = 30000,
  ): Promise<PlateRecognitionResult> {
    const baseUrl = this.configService.getOrThrow<string>('AI_SERVICE_URL');
    const formData = new FormData();
    formData.append(
      'image',
      new Blob([new Uint8Array(image.buffer)]),
      image.originalname,
    );

    try {
      const response = await firstValueFrom(
        this.httpService.post<PlateRecognitionResult>(
          `${baseUrl}/api/v1/plate/recognize`,
          formData,
          { timeout: Math.min(timeoutMs, 30000) },
        ),
      );
      return response.data;
    } catch (error) {
      this.logger.error('Gọi AI service thất bại', error as Error);
      throw new ServiceUnavailableException(
        VehicleCheckinErrorMessage.AI_SERVICE_UNAVAILABLE,
      );
    }
  }

  /** Tìm khuôn mặt rõ nhất + chấm chất lượng; ok=true mới có embedding để lưu/so khớp. */
  async analyzeFace(image: RecognizableImage): Promise<FaceAnalysisResult> {
    const baseUrl = this.configService.getOrThrow<string>('AI_SERVICE_URL');
    const formData = new FormData();
    formData.append(
      'image',
      new Blob([new Uint8Array(image.buffer)]),
      image.originalname,
    );

    try {
      const response = await firstValueFrom(
        this.httpService.post<FaceAnalysisResult>(
          `${baseUrl}/api/v1/face/analyze`,
          formData,
          { timeout: 15000 },
        ),
      );
      return response.data;
    } catch (error) {
      this.logger.error('Gọi AI service (khuôn mặt) thất bại', error as Error);
      throw new ServiceUnavailableException(
        VehicleCheckinErrorMessage.FACE_SERVICE_UNAVAILABLE,
      );
    }
  }

  /** So 2 vector khuôn mặt - ngưỡng do AI service quyết định (FACE_MATCH_THRESHOLD). */
  async verifyFace(
    embeddingA: number[],
    embeddingB: number[],
  ): Promise<FaceVerifyResult> {
    const baseUrl = this.configService.getOrThrow<string>('AI_SERVICE_URL');
    try {
      const response = await firstValueFrom(
        this.httpService.post<FaceVerifyResult>(
          `${baseUrl}/api/v1/face/verify`,
          { embedding_a: embeddingA, embedding_b: embeddingB },
          { timeout: 10000 },
        ),
      );
      return response.data;
    } catch (error) {
      this.logger.error('So khớp khuôn mặt thất bại', error as Error);
      throw new ServiceUnavailableException(
        VehicleCheckinErrorMessage.FACE_SERVICE_UNAVAILABLE,
      );
    }
  }
}
