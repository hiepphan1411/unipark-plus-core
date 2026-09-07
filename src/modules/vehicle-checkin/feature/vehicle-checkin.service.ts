import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { MqttService } from '../../../mqtt/mqtt.service';
import { AiRecognitionService } from './ai-recognition.service';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { Vehicle } from '../data-access/vehicle.entity';
import { ParkingSession } from '../data-access/parking-session.entity';
import {
  CreateParkingSessionDto,
  ParkingSessionResponseDto,
} from '../dto/create-parking-session.dto';
import { TriggerCameraDto } from '../dto/trigger-camera.dto';
import { toParkingSessionResponseDto } from '../util/vehicle-checkin.mapper';
import {
  CheckinStatus,
  VEHICLE_CHECKIN_MODULE_NAME,
  VehicleCheckinErrorMessage,
} from '../util/vehicle-checkin.constants';

const MIN_PLATE_CONFIDENCE = 0.8;

@Injectable()
export class VehicleCheckinService {
  private readonly logger = new Logger(VehicleCheckinService.name);

  constructor(
    private readonly mqttService: MqttService,
    private readonly aiRecognitionService: AiRecognitionService,
    private readonly vehicleCheckinRepository: VehicleCheckinRepository,
    private readonly httpService: HttpService,
  ) {}

  ping(): { status: string; module: string } {
    return { status: 'ok', module: VEHICLE_CHECKIN_MODULE_NAME };
  }

  async createParkingSession(
    dto: CreateParkingSessionDto,
    image: Express.Multer.File,
  ): Promise<ParkingSessionResponseDto> {
    if (!image) {
      throw new BadRequestException(VehicleCheckinErrorMessage.IMAGE_REQUIRED);
    }

    const result = await this.aiRecognitionService.recognizePlate(image);
    if (
      !result.success ||
      !result.plate_text ||
      result.confidence == null ||
      result.confidence < MIN_PLATE_CONFIDENCE
    ) {
      throw new UnprocessableEntityException(
        VehicleCheckinErrorMessage.PLATE_CONFIDENCE_TOO_LOW,
      );
    }

    let vehicle = await this.vehicleCheckinRepository.findVehicleByPlate(
      result.plate_text,
    );
    if (!vehicle) {
      vehicle = new Vehicle();
      vehicle.plate = result.plate_text;
      vehicle.ownerId = dto.userId;
      vehicle = await this.vehicleCheckinRepository.saveVehicle(vehicle);
    }

    const session = new ParkingSession();
    session.vehicleId = vehicle.id;
    session.userId = dto.userId ?? null;
    session.entryPlate = result.plate_text;
    session.exitPlate = null;
    session.entryImage = result.annotated_image;
    session.exitImage = null;
    session.exitTime = null;
    session.feeToBePaid = null;
    session.status = CheckinStatus.CHECKED_IN;

    const saved = await this.vehicleCheckinRepository.saveSession(session);
    return toParkingSessionResponseDto(saved);
  }

  async triggerCameraCapture(dto: TriggerCameraDto): Promise<{
    message: string;
    esp32Status: number;
    esp32Data: any;
  }> {
    try {
      this.logger.log(
        `Phát tín hiệu kích hoạt chụp ảnh tới ESP32-CAM: ${dto.cameraUrl}`,
      );
      const response = await firstValueFrom(
        this.httpService.get(dto.cameraUrl, { timeout: 15000 }),
      );
      return {
        message: 'Đã phát tín hiệu chụp tới ESP32-CAM thành công!',
        esp32Status: response.status,
        esp32Data: response.data,
      };
    } catch (error) {
      this.logger.error(
        `Lỗi khi kết nối tới ESP32-CAM (${dto.cameraUrl}): ${(error as Error).message}`,
      );
      throw new ServiceUnavailableException(
        `Không thể kết nối tới ESP32-CAM tại ${dto.cameraUrl}. Vui lòng kiểm tra địa chỉ IP và kết nối WiFi của ESP32-CAM.`,
      );
    }
  }

  async triggerCameraAndReturnJpg(cameraUrl: string): Promise<Buffer> {
    try {
      this.logger.log(
        `Phát tín hiệu kích hoạt chụp ảnh và trích xuất file JPEG: ${cameraUrl}`,
      );
      const response = await firstValueFrom(
        this.httpService.get(cameraUrl, { timeout: 15000 }),
      );

      const data = response.data;
      let base64Str = '';

      if (typeof data === 'string') {
        try {
          const parsed = JSON.parse(data);
          base64Str = parsed.entryImage || parsed.annotated_image || '';
        } catch {
          base64Str = data;
        }
      } else if (typeof data === 'object' && data !== null) {
        base64Str = (data as any).entryImage || (data as any).annotated_image || '';
      }

      const cleanBase64 = base64Str.replace(/^data:image\/[a-z]+;base64,/, '');

      if (!cleanBase64) {
        throw new Error('Không tìm thấy dữ liệu ảnh Base64 trong kết quả phản hồi!');
      }

      return Buffer.from(cleanBase64, 'base64');
    } catch (error) {
      this.logger.error(
        `Lỗi khi trích xuất file JPEG từ ESP32-CAM (${cameraUrl}): ${(error as Error).message}`,
      );
      throw new ServiceUnavailableException(
        `Không thể kích hoạt hoặc trích xuất file ảnh từ ESP32-CAM tại ${cameraUrl}.`,
      );
    }
  }

  async testFetchCameraPhoto(dto: TriggerCameraDto): Promise<{
    status: string;
    message: string;
    imageSizeBytes: number;
    imageBase64: string;
  }> {
    try {
      this.logger.log(
        `[TEST MODE] Gửi request lấy ảnh trực tiếp từ ESP32-CAM: ${dto.cameraUrl}`,
      );
      const response = await firstValueFrom(
        this.httpService.get(dto.cameraUrl, {
          responseType: 'arraybuffer',
          timeout: 15000,
        }),
      );

      const buffer = Buffer.from(response.data);
      const base64 = buffer.toString('base64');
      const dataUrl = `data:image/jpeg;base64,${base64}`;

      return {
        status: 'success',
        message:
          'Lấy ảnh thành công từ ESP32-CAM (Chế độ Test thuần - Không qua AI/DB)!',
        imageSizeBytes: buffer.length,
        imageBase64: dataUrl,
      };
    } catch (error) {
      this.logger.error(
        `Lỗi khi lấy ảnh từ ESP32-CAM (${dto.cameraUrl}): ${(error as Error).message}`,
      );
      throw new ServiceUnavailableException(
        `Không thể lấy ảnh từ ESP32-CAM tại ${dto.cameraUrl}. Vui lòng kiểm tra địa chỉ IP và WiFi.`,
      );
    }
  }

  testReceivePhoto(image: Express.Multer.File): {
    status: string;
    message: string;
    imageSizeBytes: number;
    filename: string;
    imageBase64: string;
  } {
    if (!image) {
      throw new BadRequestException('Thiếu file ảnh ("image")');
    }

    const base64 = image.buffer.toString('base64');
    return {
      status: 'success',
      message:
        'Backend đã nhận ảnh thành công từ ESP32-CAM (Chế độ Test thuần - Không qua AI/DB)!',
      imageSizeBytes: image.size,
      filename: image.originalname,
      imageBase64: `data:image/jpeg;base64,${base64}`,
    };
  }

  async fetchRawCameraImage(cameraUrl: string): Promise<Buffer> {
    try {
      this.logger.log(
        `[TEST MODE] Lấy file ảnh binary trực tiếp từ ESP32-CAM: ${cameraUrl}`,
      );
      const response = await firstValueFrom(
        this.httpService.get(cameraUrl, {
          responseType: 'arraybuffer',
          timeout: 15000,
        }),
      );
      return Buffer.from(response.data);
    } catch (error) {
      this.logger.error(
        `Lỗi khi lấy file ảnh từ ESP32-CAM (${cameraUrl}): ${(error as Error).message}`,
      );
      throw new ServiceUnavailableException(
        `Không thể lấy ảnh từ ESP32-CAM tại ${cameraUrl}. Vui lòng kiểm tra lại địa chỉ IP và WiFi ESP32-CAM.`,
      );
    }
  }

  // TODO: implement checkout flow (exitTime/exitPlate/exitImage) driven by MQTT gate events
}
