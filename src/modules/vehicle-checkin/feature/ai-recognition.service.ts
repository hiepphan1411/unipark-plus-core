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

@Injectable()
export class AiRecognitionService {
  private readonly logger = new Logger(AiRecognitionService.name);

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) { }

  async recognizePlate(
    image: Express.Multer.File,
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
      this.logger.error('Gọi AI service thất bại', (error as Error).message);

      const isDev = this.configService.get<string>('NODE_ENV') !== 'production';
      const allowMock =
        this.configService.get<string>('MOCK_AI_SERVICE') === 'true' || isDev;

      if (allowMock) {
        this.logger.warn(
          '[DEV MODE] AI Service (http://localhost:8000) chưa bật. Tự động giả lập kết quả nhận diện biển số [59F1-12345] để test luồng Check-in!',
        );
        return {
          success: true,
          plate_text: '59F1-12345',
          confidence: 0.95,
          detection: { bbox: [100, 100, 300, 200], confidence: 0.95 },
          processing_time_ms: 120,
          message: 'Mock plate recognition for dev testing',
          annotated_image: `data:image/jpeg;base64,${image.buffer.toString('base64')}`,
        };
      }

      throw new ServiceUnavailableException(
        VehicleCheckinErrorMessage.AI_SERVICE_UNAVAILABLE,
      );
    }
  }
}
