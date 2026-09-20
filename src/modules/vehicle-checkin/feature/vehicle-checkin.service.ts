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
import { GateMonitorGateway } from './gate-monitor.gateway';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { RfidRecognitionAttemptRepository } from '../data-access/rfid-recognition-attempt.repository';
import { Vehicle } from '../data-access/vehicle.entity';
import { ParkingSession } from '../data-access/parking-session.entity';
import { RfidCard } from '../data-access/rfid-card.entity';
import { UserRepository } from '../../auth/data-access/user.repository';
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
  toRfidCardAssignResponseDto,
  toVehicleResponseDto,
} from '../util/vehicle-checkin.mapper';
import {
  CardCheckinDto,
  CardCheckinResponseDto,
} from '../dto/card-checkin.dto';
import { ManualCheckinOverrideDto } from '../dto/manual-checkin-override.dto';
import { ManualCheckoutOverrideDto } from '../dto/manual-checkout-override.dto';
import {
  AssignRfidCardDto,
  RfidCardAssignResponseDto,
} from '../dto/assign-rfid-card.dto';
import { RfidCardLookupResponseDto } from '../dto/rfid-card-lookup.dto';
import { PlateRecognitionResponseDto } from '../dto/plate-recognition.dto';
import { GateConfigResponseDto } from '../dto/gate-config-response.dto';
import { VehicleOwnerLookupResponseDto } from '../dto/vehicle-owner-lookup.dto';
import { GateMonitorCardOwner } from '../dto/gate-monitor-event.dto';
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
    private readonly userRepository: UserRepository,
    private readonly configService: ConfigService,
    private readonly rfidRecognitionAttemptRepository: RfidRecognitionAttemptRepository,
    private readonly gateMonitorGateway: GateMonitorGateway,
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

  /**
   * Nhận diện biển số từ ảnh khách hàng tự chụp/chọn để đăng ký xe (mobile). Tự động gọi
   * lại AI service tối đa PLATE_RECOGNITION_MAX_RETRIES lần nếu độ tin cậy chưa đạt ngưỡng
   * (AI_MIN_PLATE_CONFIDENCE). CHƯA lưu gì vào DB - chỉ trả biển số gợi ý để khách hàng xem/
   * sửa rồi xác nhận qua registerMyVehicle (POST /vehicle-checkin/vehicles) ở bước sau.
   */
  async recognizeVehiclePlate(
    image: Express.Multer.File,
  ): Promise<PlateRecognitionResponseDto> {
    if (!image) {
      throw new BadRequestException(VehicleCheckinErrorMessage.IMAGE_REQUIRED);
    }

    const maxAttempts =
      this.configService.get<number>('PLATE_RECOGNITION_MAX_RETRIES') ?? 3;
    const minConfidence = this.getMinPlateConfidence();

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const result = await this.aiRecognitionService.recognizePlate(image);
      this.logger.warn(
        `[PLATE REGISTER] lan ${attempt}/${maxAttempts}: plate_text=${result.plate_text ?? 'null'} confidence=${result.confidence ?? 'null'}`,
      );

      if (
        result.success &&
        result.plate_text &&
        result.confidence != null &&
        result.confidence >= minConfidence
      ) {
        return {
          // Trước mắt comment phần format lại ở core, dùng trực tiếp dữ liệu từ ai-service:
          // plate: normalizePlate(result.plate_text),
          plate: result.plate_text,
          confidence: result.confidence,
          annotatedImage: result.annotated_image ?? null,
          attemptsUsed: attempt,
        };
      }
    }

    throw new UnprocessableEntityException(
      VehicleCheckinErrorMessage.PLATE_RECOGNITION_FAILED,
    );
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
   * Check-in thủ công (nút "Khẩn cấp" trên màn giám sát cổng, hoặc nút vật lý tại cổng): nhân
   * viên tự xác nhận biển số bằng mắt khi AI đã thất bại quá nhiều lần, gõ tay biển số thay
   * cho AI. Vẫn đối chiếu với các xe đã đăng ký của chủ thẻ (không bỏ qua bước xác thực quyền
   * sở hữu, chỉ thay AI bằng mắt người). Ảnh vẫn được ghi nhận - lấy từ ảnh cuối cùng camera
   * chụp được (cache trong Redis bởi matchPlateAndCheckin) dù AI không đọc ra biển số từ đó.
   * LUÔN publish MQTT mở barrier: khác với nút vật lý tại cổng (mạch đã tự mở barrier độc lập
   * với endpoint này), nút trên web không có mạch vật lý nào mở hộ - bắt buộc phải tự publish.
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

    const cachedImage = await this.rfidRecognitionAttemptRepository.getLastImage(
      card.cardUid,
    );

    const session = new ParkingSession();
    session.vehicleId = matchedVehicle.id;
    session.userId = card.userId;
    session.entryPlate = dto.plate;
    session.entryImage = cachedImage;
    session.exitPlate = null;
    session.exitImage = null;
    session.exitTime = null;
    session.feeToBePaid = null;
    session.cardUid = card.cardUid;
    session.status = CheckinStatus.CHECKED_IN;

    const saved = await this.vehicleCheckinRepository.saveSession(session);
    await this.rfidRecognitionAttemptRepository.clear(card.cardUid);

    this.mqttService.publish(VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_BARRIER_COMMAND, {
      action: 'OPEN',
      sessionId: saved.id,
      cardUid: card.cardUid,
      plate: dto.plate,
    });

    const cardOwner = await this.getCardOwnerInfo(card.userId);
    this.gateMonitorGateway.broadcastEntryAttempt({
      cardUid: card.cardUid,
      outcome: 'MATCHED',
      attemptCount: 0,
      detectedPlate: dto.plate,
      entryImage: cachedImage,
      requiresEmergency: false,
      cardOwner,
      session: {
        id: saved.id,
        entryPlate: saved.entryPlate,
        entryTime: saved.entryTime.toISOString(),
      },
    });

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
   * Gán thẻ RFID vật lý cho tài khoản (bảo vệ nhập tay UID, chưa có mạch quét riêng cho
   * chức năng này). Nếu thẻ đang thuộc tài khoản khác còn hiệu lực (is_delete=false) thì
   * CHẶN HẲN (409) - không có đường "gán đè", phải hủy thẻ đó trước (revokeRfidCard) mới
   * gán được cho người khác. Chủ cũ đã bị xoá tài khoản thì gán thẳng không cần hỏi. Gán
   * thẻ mới tự động vô hiệu hoá các thẻ active khác của cùng tài khoản đích (1 tài khoản
   * chỉ có đúng 1 thẻ active tại một thời điểm).
   */
  async assignRfidCard(
    dto: AssignRfidCardDto,
  ): Promise<RfidCardAssignResponseDto> {
    const targetUser = await this.userRepository.findById(dto.userId);
    if (!targetUser || targetUser.isDelete) {
      throw new NotFoundException(
        VehicleCheckinErrorMessage.ACCOUNT_NOT_FOUND_OR_DELETED,
      );
    }

    const existingCard =
      await this.vehicleCheckinRepository.findCardByUidWithOwner(dto.cardUid);

    if (existingCard && existingCard.userId !== dto.userId) {
      const currentOwnerStillActive =
        existingCard.user && !existingCard.user.isDelete;
      if (currentOwnerStillActive) {
        throw new ConflictException({
          errorCode: 'CARD_ALREADY_OWNED',
          message: VehicleCheckinErrorMessage.CARD_ALREADY_OWNED,
          currentOwner: {
            id: existingCard.user!.id,
            fullName: existingCard.user!.fullName,
            email: existingCard.user!.email,
            phoneNumber: existingCard.user!.phoneNumber,
          },
        });
      }
    }

    const card = existingCard ?? new RfidCard();
    card.cardUid = dto.cardUid;
    card.userId = dto.userId;
    card.isActive = true;
    // existingCard (nếu có) được nạp kèm relation `user` (chủ CŨ) để kiểm tra xung đột ở
    // trên - phải xoá relation đó trước khi save, nếu không TypeORM sẽ ghi lại user_id theo
    // user.id cũ (đã nạp) thay vì theo card.userId vừa gán, do cả 2 cùng map 1 cột user_id.
    card.user = undefined;
    const saved = await this.vehicleCheckinRepository.saveCard(card);

    await this.vehicleCheckinRepository.deactivateOtherActiveCards(
      dto.userId,
      saved.id,
    );

    this.logger.warn(
      `[RFID ASSIGN] The ${dto.cardUid} da duoc gan cho user #${dto.userId}`,
    );
    return toRfidCardAssignResponseDto(saved, targetUser);
  }

  /**
   * Tra cứu trạng thái 1 thẻ RFID theo UID - dùng chung cho màn gán thẻ (kiểm tra thẻ có
   * tự do không trước khi tìm tài khoản) và màn hủy thẻ (xem ai đang giữ trước khi hủy).
   */
  async lookupRfidCard(cardUid: string): Promise<RfidCardLookupResponseDto> {
    const card =
      await this.vehicleCheckinRepository.findCardByUidWithOwner(cardUid);
    if (!card) {
      return { cardUid, exists: false, isActive: false, owner: null };
    }

    const ownerStillActive = card.user && !card.user.isDelete;
    return {
      cardUid,
      exists: true,
      isActive: card.isActive,
      owner: ownerStillActive
        ? {
            id: card.user!.id,
            fullName: card.user!.fullName,
            email: card.user!.email,
            phoneNumber: card.user!.phoneNumber,
          }
        : null,
    };
  }

  /**
   * Hủy thẻ RFID: xoá hẳn bản ghi để gỡ liên kết chủ sở hữu - dùng khi thẻ bị mất được nhặt
   * trả lại phòng quản lý, hoặc cần vô hiệu hoá vì lý do khác. UID có thể được gán lại cho
   * bất kỳ ai sau đó (không cần migration vì ParkingSession.cardUid chỉ là snapshot varchar,
   * không phải khoá ngoại tới rfid_cards.id).
   */
  async revokeRfidCard(cardUid: string): Promise<void> {
    const card = await this.vehicleCheckinRepository.findCardByUid(cardUid);
    if (!card) {
      throw new NotFoundException(
        VehicleCheckinErrorMessage.CARD_UID_NOT_FOUND,
      );
    }
    await this.vehicleCheckinRepository.deleteCard(card.id);
    this.logger.warn(
      `[RFID REVOKE] The ${cardUid} da bi huy (go lien ket chu so huu)`,
    );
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

    const cardOwner = await this.getCardOwnerInfo(card.userId);

    if (
      !result.success ||
      !result.plate_text ||
      result.confidence == null ||
      result.confidence < minConfidence
    ) {
      const capturedImage =
        result.annotated_image ?? this.bufferToDataUri(image.buffer);
      const attemptCount =
        await this.rfidRecognitionAttemptRepository.registerFailure(
          card.cardUid,
          capturedImage,
        );
      this.gateMonitorGateway.broadcastEntryAttempt({
        cardUid: card.cardUid,
        outcome: 'AI_LOW_CONFIDENCE',
        attemptCount,
        detectedPlate: null,
        entryImage: capturedImage,
        requiresEmergency: attemptCount >= 3,
        cardOwner,
      });
      return { outcome: 'AI_LOW_CONFIDENCE' };
    }

    const normalizedDetected = normalizePlate(result.plate_text);
    const matchedVehicle = vehicles.find(
      (vehicle) => normalizePlate(vehicle.plate) === normalizedDetected,
    );
    if (!matchedVehicle) {
      const capturedImage =
        result.annotated_image ?? this.bufferToDataUri(image.buffer);
      const attemptCount =
        await this.rfidRecognitionAttemptRepository.registerFailure(
          card.cardUid,
          capturedImage,
        );
      this.gateMonitorGateway.broadcastEntryAttempt({
        cardUid: card.cardUid,
        outcome: 'PLATE_MISMATCH',
        attemptCount,
        detectedPlate: result.plate_text,
        entryImage: capturedImage,
        requiresEmergency: attemptCount >= 3,
        cardOwner,
      });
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

    await this.rfidRecognitionAttemptRepository.clear(card.cardUid);
    this.gateMonitorGateway.broadcastEntryAttempt({
      cardUid: card.cardUid,
      outcome: 'MATCHED',
      attemptCount: 0,
      detectedPlate: result.plate_text,
      entryImage: saved.entryImage ?? null,
      requiresEmergency: false,
      cardOwner,
      session: {
        id: saved.id,
        entryPlate: saved.entryPlate,
        entryTime: saved.entryTime.toISOString(),
      },
    });

    return {
      outcome: 'MATCHED',
      session: saved,
      registeredPlate: matchedVehicle.plate,
    };
  }

  private bufferToDataUri(buffer: Buffer, mime = 'image/jpeg'): string {
    return `data:${mime};base64,${buffer.toString('base64')}`;
  }

  private async getCardOwnerInfo(
    userId: number,
  ): Promise<GateMonitorCardOwner | null> {
    const user = await this.userRepository.findById(userId);
    if (!user || user.isDelete) {
      return null;
    }
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      phoneNumber: user.phoneNumber,
    };
  }

  /**
   * Tra cứu chủ xe theo biển số - dùng cho màn giám sát cổng vào để hiển thị "chủ xe đã đăng
   * ký biển số này" mỗi khi bảo vệ gõ/sửa ô biển số (không phụ thuộc sự kiện WebSocket vì
   * người dùng có thể tự sửa giá trị khác với biển số AI ban đầu gửi lên).
   */
  async lookupOwnerByPlate(
    plate: string,
  ): Promise<VehicleOwnerLookupResponseDto> {
    const normalized = normalizePlate(plate);
    const vehicle =
      await this.vehicleCheckinRepository.findVehicleByNormalizedPlateWithOwner(
        normalized,
      );
    if (!vehicle) {
      return { plate, exists: false, owner: null };
    }

    const ownerStillActive = vehicle.user && !vehicle.user.isDelete;
    return {
      plate,
      exists: true,
      owner: ownerStillActive
        ? {
            id: vehicle.user!.id,
            fullName: vehicle.user!.fullName,
            email: vehicle.user!.email,
            phoneNumber: vehicle.user!.phoneNumber,
          }
        : null,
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
