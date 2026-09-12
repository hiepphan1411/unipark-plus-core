import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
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
import {
  RegisterMyVehicleDto,
  VehicleResponseDto,
} from '../dto/my-vehicle.dto';
import {
  toParkingSessionResponseDto,
  toVehicleResponseDto,
} from '../util/vehicle-checkin.mapper';
import {
  CheckinStatus,
  VEHICLE_CHECKIN_MODULE_NAME,
  VehicleCheckinErrorMessage,
} from '../util/vehicle-checkin.constants';

const MIN_PLATE_CONFIDENCE = 0.8;

/** ' 59f1-987.65 ' -> '59F1-987.65': bỏ khoảng trắng và viết hoa để so khớp biển số ổn định. */
function normalizePlate(plate: string): string {
  return plate.trim().toUpperCase().replace(/\s+/g, '');
}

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

  // ============================================================
  // Phương tiện của chủ xe (app mobile: bước 3 đăng ký & màn "Xe của tôi")
  // ============================================================

  listMyVehicles(userId: number): Promise<VehicleResponseDto[]> {
    return this.vehicleCheckinRepository
      .findVehiclesByUserId(userId)
      .then((vehicles) => vehicles.map(toVehicleResponseDto));
  }

  /**
   * Khai báo xe cho chính chủ.
   *
   * Bản ghi xe có thể đã tồn tại từ trước do cổng tự tạo khi camera bắt được biển số lạ
   * (xem createParkingSession) - trường hợp đó thì gắn chủ cho bản ghi sẵn có thay vì tạo
   * trùng, nhờ vậy lịch sử ra vào trước đó không bị mất.
   */
  async registerMyVehicle(
    userId: number,
    dto: RegisterMyVehicleDto,
  ): Promise<VehicleResponseDto> {
    const plate = normalizePlate(dto.plate);

    const existing =
      await this.vehicleCheckinRepository.findVehicleByPlate(plate);
    if (existing && existing.userId && existing.userId !== userId) {
      throw new ConflictException(
        VehicleCheckinErrorMessage.PLATE_ALREADY_REGISTERED,
      );
    }

    const ownedVehicles =
      await this.vehicleCheckinRepository.findVehiclesByUserId(userId);
    // Xe đầu tiên luôn là xe mặc định - người dùng không phải bấm thêm bước nào.
    const shouldBeDefault = dto.isDefault ?? ownedVehicles.length === 0;
    if (shouldBeDefault) {
      await this.vehicleCheckinRepository.clearDefaultVehicles(userId);
    }

    const vehicle = existing ?? new Vehicle();
    vehicle.plate = plate;
    vehicle.userId = userId;
    vehicle.vehicleType = dto.vehicleType ?? vehicle.vehicleType ?? null;
    vehicle.brandName = dto.brandName?.trim() || (vehicle.brandName ?? null);
    vehicle.isDefault = shouldBeDefault;
    vehicle.isDelete = false;

    const saved = await this.vehicleCheckinRepository.saveVehicle(vehicle);
    return toVehicleResponseDto(saved);
  }

  async setDefaultVehicle(
    userId: number,
    vehicleId: number,
  ): Promise<VehicleResponseDto> {
    const vehicle = await this.requireOwnedVehicle(vehicleId, userId);
    await this.vehicleCheckinRepository.clearDefaultVehicles(userId);
    vehicle.isDefault = true;
    const saved = await this.vehicleCheckinRepository.saveVehicle(vehicle);
    return toVehicleResponseDto(saved);
  }

  /**
   * Gỡ xe khỏi tài khoản. Dùng xoá mềm để các phiên gửi xe đã ghi nhận vẫn tham chiếu được
   * tới bản ghi xe (không làm hỏng lịch sử và số liệu đối soát).
   */
  async removeMyVehicle(userId: number, vehicleId: number): Promise<void> {
    const vehicle = await this.requireOwnedVehicle(vehicleId, userId);
    vehicle.isDelete = true;
    vehicle.isDefault = false;
    await this.vehicleCheckinRepository.saveVehicle(vehicle);

    // Còn xe khác mà không xe nào là mặc định thì nâng xe mới nhất lên làm mặc định.
    const remaining =
      await this.vehicleCheckinRepository.findVehiclesByUserId(userId);
    if (remaining.length > 0 && !remaining.some((item) => item.isDefault)) {
      remaining[0].isDefault = true;
      await this.vehicleCheckinRepository.saveVehicle(remaining[0]);
    }
  }

  private async requireOwnedVehicle(
    vehicleId: number,
    userId: number,
  ): Promise<Vehicle> {
    const vehicle =
      await this.vehicleCheckinRepository.findVehicleByIdForUser(
        vehicleId,
        userId,
      );
    if (!vehicle) {
      throw new NotFoundException(
        VehicleCheckinErrorMessage.VEHICLE_NOT_OWNED,
      );
    }
    return vehicle;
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
