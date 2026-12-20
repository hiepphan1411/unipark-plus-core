import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { toReachableCameraUrl } from '../util/camera-url.util';

@Injectable()
export class CameraCaptureService {
  private readonly logger = new Logger(CameraCaptureService.name);

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {}

  async capturePhoto(
    ipCamera: string,
    timeoutMs = 8000,
  ): Promise<Buffer | null> {
    const url = toReachableCameraUrl(
      ipCamera,
      this.configService.get<string>('CAMERA_PROXY_URL'),
    );
    try {
      const response = await firstValueFrom(
        this.httpService.get<ArrayBuffer>(url, {
          responseType: 'arraybuffer',
          timeout: Math.min(timeoutMs, 8000),
          // Gateway đi qua ngrok bản free - thiếu header này ngrok có thể trả trang cảnh báo HTML
          headers: { 'ngrok-skip-browser-warning': '1' },
        }),
      );
      return Buffer.from(response.data);
    } catch (error) {
      this.logger.error(
        `Chup anh tu camera that bai (${ipCamera} -> ${url})`,
        error as Error,
      );
      return null;
    }
  }
}
