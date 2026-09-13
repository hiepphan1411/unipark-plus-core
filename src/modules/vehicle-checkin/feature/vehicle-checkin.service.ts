import * as fs from 'fs';
import * as path from 'path';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MqttService } from '../../../mqtt/mqtt.service';
import {
  AiRecognitionService,
  RecognizableImage,
} from './ai-recognition.service';
import { CameraCaptureService } from './camera-capture.service';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { Vehicle } from '../data-access/vehicle.entity';
import { ParkingSession } from '../data-access/parking-session.entity';
import { RfidCard } from '../data-access/rfid-card.entity';
import {
  CreateParkingSessionDto,
  ParkingSessionResponseDto,
} from '../dto/create-parking-session.dto';
import {
  CardCheckinDto,
  CardCheckinResponseDto,
} from '../dto/card-checkin.dto';
import { GateConfigResponseDto } from '../dto/gate-config-response.dto';
import { toParkingSessionResponseDto } from '../util/vehicle-checkin.mapper';
import { normalizePlate } from '../util/plate-normalizer.util';
import {
  CameraType,
  CheckinStatus,
  VEHICLE_CHECKIN_MODULE_NAME,
  VEHICLE_CHECKIN_MQTT_TOPICS,
  VehicleCheckinErrorMessage,
} from '../util/vehicle-checkin.constants';

const MIN_PLATE_CONFIDENCE = 0;

type MatchOutcome =
  | { outcome: 'AI_LOW_CONFIDENCE' }
  | { outcome: 'PLATE_MISMATCH' }
  | { outcome: 'MATCHED'; session: ParkingSession; registeredPlate: string };

@Injectable()
export class VehicleCheckinService {
  private readonly logger = new Logger(VehicleCheckinService.name);

  constructor(
    private readonly mqttService: MqttService,
    private readonly aiRecognitionService: AiRecognitionService,
    private readonly cameraCaptureService: CameraCaptureService,
    private readonly vehicleCheckinRepository: VehicleCheckinRepository,
    private readonly configService: ConfigService,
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
      result.confidence < this.getMinPlateConfidence()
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

  async checkinByCard(
    dto: CardCheckinDto,
    image: Express.Multer.File,
  ): Promise<CardCheckinResponseDto> {
    if (!image) {
      throw new BadRequestException(VehicleCheckinErrorMessage.IMAGE_REQUIRED);
    }

    const card = await this.vehicleCheckinRepository.findActiveCardByUid(
      dto.cardUid,
    );
    if (!card) {
      throw new NotFoundException(VehicleCheckinErrorMessage.CARD_NOT_FOUND);
    }

    const vehicles = await this.vehicleCheckinRepository.findVehiclesByUserId(
      card.userId,
    );
    if (vehicles.length === 0) {
      throw new UnprocessableEntityException(
        VehicleCheckinErrorMessage.NO_REGISTERED_VEHICLE,
      );
    }

    const result = await this.matchPlateAndCheckin(card, vehicles, image);
    switch (result.outcome) {
      case 'AI_LOW_CONFIDENCE':
        throw new UnprocessableEntityException(
          VehicleCheckinErrorMessage.PLATE_CONFIDENCE_TOO_LOW,
        );
      case 'PLATE_MISMATCH':
        throw new ForbiddenException(VehicleCheckinErrorMessage.PLATE_MISMATCH);
      case 'MATCHED':
        return {
          ...toParkingSessionResponseDto(result.session),
          registeredPlate: result.registeredPlate,
        };
    }
  }

  /**
   * Luồng tự động qua MQTT: firmware chỉ publish cardUid khi quẹt thẻ (không kèm ảnh).
   * Core tự tìm camera cổng vào, chụp ảnh, rồi mới đối chiếu biển số.
   */
  async handleRfidScanned(cardUid: string): Promise<void> {
    const card =
      await this.vehicleCheckinRepository.findActiveCardByUid(cardUid);
    if (!card) {
      this.logger.warn(
        `The RFID khong hop le hoac da bi vo hieu hoa: ${cardUid}`,
      );
      return;
    }

    const vehicles = await this.vehicleCheckinRepository.findVehiclesByUserId(
      card.userId,
    );
    if (vehicles.length === 0) {
      this.logger.warn(
        `User ${card.userId} chua dang ky xe nao (the ${cardUid})`,
      );
      return;
    }

    const camera = await this.vehicleCheckinRepository.findCameraByType(
      CameraType.ENTRY_GATE,
    );
    if (!camera?.ipCamera) {
      this.logger.error('Chua cau hinh CameraConfig.ipCamera cho cong vao');
      return;
    }

    const buffer = await this.cameraCaptureService.capturePhoto(
      camera.ipCamera,
    );
    if (!buffer) {
      return; // CameraCaptureService da log chi tiet loi
    }

    const result = await this.matchPlateAndCheckin(card, vehicles, {
      buffer,
      originalname: 'entry-capture.jpg',
    });
    if (result.outcome !== 'MATCHED') {
      this.logger.warn(
        `Tu choi mo barrier cong vao cho the ${cardUid}: ${result.outcome}`,
      );
    }
  }

  getGateConfig(): GateConfigResponseDto {
    return {
      distanceThresholdCm:
        this.configService.get<number>('GATE_DISTANCE_THRESHOLD_CM') ?? 15,
      barrierSafetyTimeoutMs:
        this.configService.get<number>('GATE_BARRIER_SAFETY_TIMEOUT_MS') ??
        15000,
      waitForBackendTimeoutMs:
        this.configService.get<number>('GATE_WAIT_BACKEND_TIMEOUT_MS') ?? 30000,
      barrierCloseDelayMs:
        this.configService.get<number>('GATE_BARRIER_CLOSE_DELAY_MS') ?? 5000,
    };
  }

  private getMinPlateConfidence(): number {
    return (
      this.configService.get<number>('AI_MIN_PLATE_CONFIDENCE') ??
      MIN_PLATE_CONFIDENCE
    );
  }

  private saveDebugCapture(cardUid: string, dataUri: string): string | null {
    try {
      const dir = path.join(process.cwd(), 'tmp', 'debug-captures');
      fs.mkdirSync(dir, { recursive: true });

      const matched = /^data:image\/(\w+);base64,(.+)$/.exec(dataUri);
      const ext = matched ? matched[1] : 'jpg';
      const base64Data = matched ? matched[2] : dataUri;

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const filePath = path.join(dir, `${timestamp}-${cardUid}.${ext}`);
      fs.writeFileSync(filePath, Buffer.from(base64Data, 'base64'));
      return filePath;
    } catch (error) {
      this.logger.error(
        `Khong luu duoc anh debug: ${(error as Error).message}`,
      );
      return null;
    }
  }

  private async matchPlateAndCheckin(
    card: RfidCard,
    vehicles: Vehicle[],
    image: RecognizableImage,
  ): Promise<MatchOutcome> {
    const result = await this.aiRecognitionService.recognizePlate(image);
    const minConfidence = this.getMinPlateConfidence();

    this.logger.warn(
      `[AI] the ${card.cardUid}: plate_text=${result.plate_text ?? 'null'} confidence=${result.confidence ?? 'null'} (nguong toi thieu ${minConfidence})`,
    );
    if (
      result.annotated_image &&
      this.configService.get<string>('NODE_ENV') !== 'production'
    ) {
      const savedPath = this.saveDebugCapture(
        card.cardUid,
        result.annotated_image,
      );
      if (savedPath) {
        this.logger.warn(`[AI] anh annotated da luu tai: ${savedPath}`);
      }
    }

    if (
      !result.success ||
      !result.plate_text ||
      result.confidence == null ||
      result.confidence < minConfidence
    ) {
      return { outcome: 'AI_LOW_CONFIDENCE' };
    }

    const normalizedDetected = normalizePlate(result.plate_text);
    const matchedVehicle = vehicles.find(
      (vehicle) => normalizePlate(vehicle.plate) === normalizedDetected,
    );
    if (!matchedVehicle) {
      return { outcome: 'PLATE_MISMATCH' };
    }

    const session = new ParkingSession();
    session.vehicleId = matchedVehicle.id;
    session.userId = card.userId;
    session.entryPlate = result.plate_text;
    session.exitPlate = null;
    session.entryImage = result.annotated_image;
    session.exitImage = null;
    session.exitTime = null;
    session.feeToBePaid = null;
    session.cardUid = card.cardUid;
    session.status = CheckinStatus.CHECKED_IN;

    const saved = await this.vehicleCheckinRepository.saveSession(session);

    this.mqttService.publish(
      VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_BARRIER_COMMAND,
      {
        action: 'OPEN',
        sessionId: saved.id,
        cardUid: card.cardUid,
        plate: result.plate_text,
      },
    );

    return {
      outcome: 'MATCHED',
      session: saved,
      registeredPlate: matchedVehicle.plate,
    };
  }

  // TODO: implement checkout flow (exitTime/exitPlate/exitImage) driven by MQTT gate events
}
