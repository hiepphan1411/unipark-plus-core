import {
  BadRequestException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { MqttService } from '../../../mqtt/mqtt.service';
import { AiRecognitionService } from './ai-recognition.service';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { Vehicle } from '../data-access/vehicle.entity';
import { ParkingSession } from '../data-access/parking-session.entity';
import {
  CreateParkingSessionDto,
  ParkingSessionResponseDto,
} from '../dto/create-parking-session.dto';
import { toParkingSessionResponseDto } from '../util/vehicle-checkin.mapper';
import {
  CheckinStatus,
  VEHICLE_CHECKIN_MODULE_NAME,
  VehicleCheckinErrorMessage,
} from '../util/vehicle-checkin.constants';

const MIN_PLATE_CONFIDENCE = 0.8;

@Injectable()
export class VehicleCheckinService {
  constructor(
    private readonly mqttService: MqttService,
    private readonly aiRecognitionService: AiRecognitionService,
    private readonly vehicleCheckinRepository: VehicleCheckinRepository,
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

  // TODO: implement checkout flow (exitTime/exitPlate/exitImage) driven by MQTT gate events
}
