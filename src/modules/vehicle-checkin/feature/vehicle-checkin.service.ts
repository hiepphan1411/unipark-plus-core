import * as fs from 'fs';
import * as path from 'path';
import {
  BadRequestException,
  ConflictException,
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
  RegisterMyVehicleDto,
  VehicleResponseDto,
} from '../dto/my-vehicle.dto';
import {
  toParkingSessionResponseDto,
  toVehicleResponseDto,
} from '../util/vehicle-checkin.mapper';
import {
  CardCheckinDto,
  CardCheckinResponseDto,
} from '../dto/card-checkin.dto';
import { ManualCheckinOverrideDto } from '../dto/manual-checkin-override.dto';
import { ManualCheckoutOverrideDto } from '../dto/manual-checkout-override.dto';
import { GateConfigResponseDto } from '../dto/gate-config-response.dto';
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
    const vehicle = await this.vehicleCheckinRepository.findVehicleByIdForUser(
      vehicleId,
      userId,
    );
    if (!vehicle) {
      throw new NotFoundException(VehicleCheckinErrorMessage.VEHICLE_NOT_OWNED);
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
   * Check-in thủ công: nhân viên tự xác nhận biển số bằng mắt (qua camera) khi AI đã từ
   * chối quá nhiều lần, gõ tay biển số thay cho AI. Vẫn đối chiếu với các xe đã đăng ký của
   * chủ thẻ (không bỏ qua bước xác thực quyền sở hữu, chỉ thay AI bằng mắt người).
   * Không publish MQTT mở barrier - barrier đã được firmware mở ngay khi nhân viên bấm nút
   * khẩn cấp tại cổng, độc lập với endpoint này (chỉ để ghi nhận dữ liệu).
   */
  async manualCheckinOverride(
    dto: ManualCheckinOverrideDto,
  ): Promise<CardCheckinResponseDto> {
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

    const normalizedTyped = normalizePlate(dto.plate);
    const matchedVehicle = vehicles.find(
      (vehicle) => normalizePlate(vehicle.plate) === normalizedTyped,
    );
    if (!matchedVehicle) {
      throw new ForbiddenException(VehicleCheckinErrorMessage.PLATE_MISMATCH);
    }

    const session = new ParkingSession();
    session.vehicleId = matchedVehicle.id;
    session.userId = card.userId;
    session.entryPlate = dto.plate;
    session.entryImage = null;
    session.exitPlate = null;
    session.exitImage = null;
    session.exitTime = null;
    session.feeToBePaid = null;
    session.cardUid = card.cardUid;
    session.status = CheckinStatus.CHECKED_IN;

    const saved = await this.vehicleCheckinRepository.saveSession(session);
    this.logger.warn(
      `[MANUAL OVERRIDE] Check-in thu cong the ${card.cardUid}, bien so nhan vien nhap: ${dto.plate}`,
    );
    return {
      ...toParkingSessionResponseDto(saved),
      registeredPlate: matchedVehicle.plate,
    };
  }

  /**
   * Check-out thủ công: tương tự manualCheckinOverride nhưng cho chiều ra - tìm xe theo
   * biển số nhân viên nhập, đóng phiên gửi xe đang mở của xe đó. Chưa tính phí (chưa có quy
   * tắc tính phí nào được định nghĩa trong hệ thống).
   */
  async manualCheckoutOverride(
    dto: ManualCheckoutOverrideDto,
  ): Promise<ParkingSessionResponseDto> {
    const normalized = normalizePlate(dto.plate);
    const vehicle =
      await this.vehicleCheckinRepository.findVehicleByNormalizedPlate(
        normalized,
      );
    if (!vehicle) {
      throw new NotFoundException(VehicleCheckinErrorMessage.VEHICLE_NOT_FOUND);
    }

    const session =
      await this.vehicleCheckinRepository.findActiveSessionByVehicleId(
        vehicle.id,
      );
    if (!session) {
      throw new NotFoundException(VehicleCheckinErrorMessage.SESSION_NOT_FOUND);
    }

    session.status = CheckinStatus.CHECKED_OUT;
    session.exitPlate = dto.plate;
    session.exitTime = new Date();
    const saved = await this.vehicleCheckinRepository.saveSession(session);
    this.logger.warn(
      `[MANUAL OVERRIDE] Check-out thu cong xe ${vehicle.plate} (session ${session.id})`,
    );
    return toParkingSessionResponseDto(saved);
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

  async getActiveSessions(): Promise<any[]> {
    const sessions = await this.vehicleCheckinRepository.findActiveSessions();
    return sessions.map(s => ({
      id: s.id,
      plate: s.entryPlate,
      type: s.userId ? 'student' : 'guest', // Demo mapping
      entryTime: s.entryTime,
      status: s.status,
    }));
  }

  async getSessionHistory(): Promise<any[]> {
    const sessions = await this.vehicleCheckinRepository.findSessionHistory();
    return sessions.map(s => ({
      id: s.id,
      plate: s.entryPlate,
      type: s.userId ? 'student' : 'guest',
      entryTime: s.entryTime,
      exitTime: s.exitTime,
      status: s.status,
    }));
  }

  async getActiveGuests(): Promise<any[]> {
    const sessions = await this.vehicleCheckinRepository.findActiveGuestSessions();
    return sessions.map(s => ({
      id: s.id,
      plate: s.entryPlate,
      entryTime: s.entryTime,
      status: s.status,
    }));
  }

  async getMyCurrentSession(userId: number): Promise<ParkingSessionResponseDto | null> {
    const session = await this.vehicleCheckinRepository.findCurrentSessionByUserId(userId);
    return session ? toParkingSessionResponseDto(session) : null;
  }

  async getMySessionHistory(
    userId: number,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: ParkingSessionResponseDto[]; total: number; page: number; limit: number }> {
    const result = await this.vehicleCheckinRepository.findSessionHistoryByUserId(userId, page, limit);
    return {
      data: result.data.map(toParkingSessionResponseDto),
      total: result.total,
      page,
      limit,
    };
  }
}
