import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import { VehicleCheckinErrorMessage } from '../util/vehicle-checkin.constants';

export interface PlateDetectionInfo {
  bbox: [number, number, number, number];
  confidence: number;
}

export interface PlateRecognitionResult {
  success: boolean;
  plate_text: string | null;
  confidence: number | null;
  detection: PlateDetectionInfo | null;
  processing_time_ms: number;
  message: string | null;
  annotated_image: string | null;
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
          { timeout: 15000 },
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
}
