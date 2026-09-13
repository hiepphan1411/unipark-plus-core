import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';

@Injectable()
export class CameraCaptureService {
  private readonly logger = new Logger(CameraCaptureService.name);

  constructor(private readonly httpService: HttpService) {}

  async capturePhoto(ipCamera: string): Promise<Buffer | null> {
    try {
      const response = await firstValueFrom(
        this.httpService.get<ArrayBuffer>(ipCamera, {
          responseType: 'arraybuffer',
          timeout: 8000,
        }),
      );
      return Buffer.from(response.data);
    } catch (error) {
      this.logger.error(
        `Chup anh tu camera that bai (${ipCamera})`,
        error as Error,
      );
      return null;
    }
  }
}
