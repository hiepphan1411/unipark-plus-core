import * as fs from 'fs';
import * as path from 'path';
import type { EntityManager } from 'typeorm';
import { SepayWebhookPayloadDto } from '../../payment/dto/sepay-webhook-payload.dto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { GateAuditService } from './gate-audit.service';
import { LostVehicleService } from './lost-vehicle.service';
import type { LostVehicleReport } from '../data-access/lost-vehicle-report.entity';
import {
  LostVehicleErrorMessage,
  type LostReportExitChannel,
} from '../util/lost-vehicle.constants';
import type {
  GateOperator,
  GateOverrideContextDto,
} from '../dto/gate-audit.dto';
import {
  GATE_OVERRIDE_REASON_LABELS,
  GateAuditAction,
  GateAuditErrorMessage,
} from '../util/gate-audit.constants';
import { ConfigService } from '@nestjs/config';
import { usablePlate } from '../../../common/utils/plate-reading';
import { MqttService } from '../../../mqtt/mqtt.service';
import {
  AiRecognitionService,
  PlateRecognitionResult,
  RecognizableImage,
} from './ai-recognition.service';
import { CameraCaptureService } from './camera-capture.service';
import { NotificationService } from '../../notification/feature/notification.service';
import {
  NotificationDelivery,
  NotificationType,
} from '../../notification/util/notification.constants';
import { ReputationService } from '../../reputation/feature/reputation.service';
import { ReputationEventType } from '../../reputation/util/reputation.constants';
import type { ParkingCharge } from '../../config/feature/pricing/pricing.service';
import type { FlowTrace } from '../util/flow-trace';
import { FlowRun } from '../util/flow-run';
import { GateMonitorGateway } from './gate-monitor.gateway';
import { ParkingSlotService } from './parking-slot.service';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { RfidRecognitionAttemptRepository } from '../data-access/rfid-recognition-attempt.repository';
import { Vehicle } from '../data-access/vehicle.entity';
import { ParkingSession } from '../data-access/parking-session.entity';
import { RfidCard } from '../data-access/rfid-card.entity';
import { UserRepository } from '../../auth/data-access/user.repository';
import { UserStatus } from '../../auth/util/auth.constants';
import { PaymentService } from '../../payment/feature/payment.service';
import { generateReferenceCode } from '../../payment/util/reference-code.util';
import { InsufficientBalanceException } from '../../payment/exceptions/insufficient-balance.exception';
import { PricingService } from '../../config/feature/pricing/pricing.service';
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
  toGateResponseDto,
} from '../util/vehicle-checkin.mapper';
import { GateResponseDto } from '../dto/gate-response.dto';
import {
  GuestCashPaymentResponseDto,
  GuestPaymentHintDto,
} from '../dto/walk-in.dto';
import {
  CardCheckinDto,
  CardCheckinResponseDto,
} from '../dto/card-checkin.dto';
import { ManualCheckinOverrideDto } from '../dto/manual-checkin-override.dto';
import {
  ManualCheckoutOverrideDto,
  ManualCheckoutOverrideResponseDto,
} from '../dto/manual-checkout-override.dto';
import {
  AssignRfidCardDto,
  RfidCardAssignResponseDto,
} from '../dto/assign-rfid-card.dto';
import { RfidCardLookupResponseDto } from '../dto/rfid-card-lookup.dto';
import { PlateRecognitionResponseDto } from '../dto/plate-recognition.dto';
import { GateConfigResponseDto } from '../dto/gate-config-response.dto';
import { VehicleOwnerLookupResponseDto } from '../dto/vehicle-owner-lookup.dto';
import {
  GateDirection,
  GateExitAttemptSessionInfo,
  GateMonitorCardOwner,
} from '../dto/gate-monitor-event.dto';
import { normalizePlate, samePlate } from '../util/plate-normalizer.util';
import { confirmGatePlate } from '../util/gate-plate-retry';
import {
  CameraType,
  CheckinStatus,
  CheckoutPaymentMethod,
  LOST_BARRIER_RESEND_WINDOW_MS,
  parsePhoneCredential,
  PhoneTapOutcome,
  toPhoneCredential,
  VEHICLE_CHECKIN_MODULE_NAME,
  VEHICLE_CHECKIN_MQTT_TOPICS,
  VehicleCheckinErrorMessage,
} from '../util/vehicle-checkin.constants';

const MIN_PLATE_CONFIDENCE = 0.8;
// Mã lỗi Postgres khi vi phạm unique index
const UNIQUE_VIOLATION = '23505';
/** Lượt nhập tay chỉ chờ camera chừng này rồi đi tiếp không ảnh (xem captureGateImage). */
const MANUAL_CAPTURE_TIMEOUT_MS = 2500;

interface BlockingSession {
  session: ParkingSession;
  blockedBy: 'CARD' | 'ACCOUNT';
}

type MatchOutcome =
  | { outcome: 'AI_LOW_CONFIDENCE'; attemptCount: number }
  | { outcome: 'PLATE_MISMATCH'; attemptCount: number; detectedPlate: string }
  | { outcome: 'MATCHED'; session: ParkingSession; registeredPlate: string };

type CheckoutMatchOutcome =
  | { outcome: 'AI_LOW_CONFIDENCE'; attemptCount: number }
  | { outcome: 'PLATE_MISMATCH'; attemptCount: number; detectedPlate: string }
  | { outcome: 'MATCHED'; checkout: CheckoutOutcome };

/**
 * Kết quả một lượt ở làn sau khi đã biết thẻ. outcome là mã gửi kèm DENY cho firmware
 * ('MATCHED', 'ALREADY_PARKED', 'CAMERA_ERROR'...). session: phiên vừa mở (vào), phiên vừa
 * đóng (ra) hoặc phiên đang chặn (ALREADY_PARKED).
 */
interface GateRunResult {
  outcome: string;
  attemptCount?: number;
  detectedPlate?: string | null;
  session?: ParkingSession;
  checkout?: CheckoutOutcome;
}

/** Kết quả lượt chạm điện thoại trả về cho PhoneTapService. */
export interface PhoneGateResult {
  outcome: PhoneTapOutcome;
  /** Số lần nhận diện thất bại liên tiếp của lượt này (0 khi không phải lỗi AI/biển số). */
  attemptCount: number;
  detectedPlate: string | null;
  session: ParkingSession | null;
  checkout: CheckoutOutcome | null;
}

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
    // forwardRef: PaymentService giờ cũng cần gọi ngược lại VehicleCheckinService (webhook
    // SePay xác nhận thanh toán QR checkout) - xem comment tương ứng ở payment.service.ts.
    @Inject(forwardRef(() => PaymentService))
    private readonly paymentService: PaymentService,
    private readonly pricingService: PricingService,
    private readonly notificationService: NotificationService,
    private readonly reputationService: ReputationService,
    private readonly parkingSlotService: ParkingSlotService,
    private readonly gateAuditService: GateAuditService,
    private readonly lostVehicleService: LostVehicleService,
  ) {}

  // #region Giữ xe khi báo mất
  /**
   * Chốt "giữ xe" của báo mất xe: có vụ đang giữ phiên này thì ghi lượt bị chặn, báo bảo vệ và
   * trả vụ đó để nơi gọi từ chối lượt ra theo cách của luồng mình.
   */
  async checkExitHold(
    sessionId: string,
    channel: LostReportExitChannel,
    detail?: { operatorUserId?: number; plate?: string | null },
  ): Promise<LostVehicleReport | null> {
    const hold = await this.lostVehicleService.findActiveHold(sessionId);
    if (hold) {
      await this.lostVehicleService.recordBlockedExit(hold, channel, detail);
    }
    return hold;
  }
  // #endregion

  ping(): { status: string; module: string } {
    return { status: 'ok', module: VEHICLE_CHECKIN_MODULE_NAME };
  }

  // #region Xe của tôi (app)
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
      // Chủ cũ đã gỡ xe khỏi tài khoản (bán xe) thì người mua khai lại được. Xe còn gắn với tài
      // khoản khác thì không tự giành được - phải mang giấy đăng ký xe tới admin chuyển chủ.
      if (!existing.isDelete) {
        throw new ConflictException(
          VehicleCheckinErrorMessage.PLATE_ALREADY_REGISTERED,
        );
      }
      if (
        await this.vehicleCheckinRepository.findActiveSessionByVehicleId(
          existing.id,
        )
      ) {
        throw new ConflictException(
          VehicleCheckinErrorMessage.PLATE_ALREADY_IN_LOT,
        );
      }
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

      if (usablePlate(result, minConfidence)) {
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
  // #endregion

  // #region Check-in khách vãng lai (biển số)
  /**
   * Check-in khách vãng lai: KHÔNG cần tài khoản hay thẻ RFID, chỉ cần ảnh chụp biển số tại
   * cổng vào - đây là luồng CHÍNH cho khách vãng lai (walk-in), không phải chỉ là phương án dự
   * phòng. Cũng dùng được khi luồng quẹt thẻ RFID + đối chiếu biển số (checkinByCard) thất bại,
   * vì không đòi hỏi đối chiếu với xe đã đăng ký.
   */
  async createParkingSession(
    dto: CreateParkingSessionDto,
    image: Express.Multer.File,
  ): Promise<ParkingSessionResponseDto> {
    if (!image) {
      throw new BadRequestException(VehicleCheckinErrorMessage.IMAGE_REQUIRED);
    }

    const result = await this.aiRecognitionService.recognizePlate(image);
    if (!this.isAcceptedPlate(result)) {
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

    const saved = await this.openSession({
      vehicleId: vehicle.id,
      userId: dto.userId ?? null,
      plate: result.plate_text,
      entryImage: result.annotated_image,
    });
    return toParkingSessionResponseDto(saved);
  }
  // #endregion

  // #region Check-in bằng thẻ (có tài khoản)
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

    await this.assertNoActiveSession(card.cardUid, card.userId);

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
  // #endregion

  // #region Check-in tay (bảo vệ)
  /**
   * Check-in thủ công (nút "Khẩn cấp" trên màn giám sát cổng, hoặc nút vật lý tại cổng): nhân
   * viên tự xác nhận biển số bằng mắt khi AI đã thất bại quá nhiều lần, gõ tay biển số thay
   * cho AI. Vẫn đối chiếu với các xe đã đăng ký của chủ thẻ (không bỏ qua bước xác thực quyền
   * sở hữu, chỉ thay AI bằng mắt người). Ảnh vẫn được ghi nhận - lấy từ ảnh cuối cùng camera
   * chụp được (cache trong Redis bởi matchPlateAndCheckin) dù AI không đọc ra biển số từ đó.
   * LUÔN publish MQTT mở barrier: khác với nút vật lý tại cổng (mạch đã tự mở barrier độc lập
   * với endpoint này), nút trên web không có mạch vật lý nào mở hộ - bắt buộc phải tự publish.
   * Không có thẻ thì đi nhánh chỉ biển số (manualCheckinByPlate).
   */
  async manualCheckinOverride(
    dto: ManualCheckinOverrideDto,
    operator: GateOperator,
  ): Promise<CardCheckinResponseDto> {
    const cardUid = dto.cardUid?.trim();
    // Lượt vào không lấy được xe của ai nên chỉ cần lý do; luật chặt nằm ở lượt ra
    await this.gateAuditService.assertOverrideAllowed({
      direction: 'entry',
      context: dto,
      hasCredential: !!cardUid,
      ownerUserId: null,
      operator,
    });
    return cardUid
      ? this.manualCheckinWithCard(cardUid, dto.plate, dto, operator)
      : this.manualCheckinByPlate(dto.plate, dto, operator);
  }

  /**
   * Ghi nhật ký TRƯỚC khi mở phiên (id phiên sinh sẵn): ghi hỏng thì chưa có gì xảy ra, bảo vệ
   * bấm lại được; ngược lại thì phiên đã mở mà không ai biết ai cho vào.
   */
  private async recordManualCheckin(params: {
    run: FlowRun;
    sessionId: string;
    plate: string;
    cardUid: string | null;
    ownerUserId: number | null;
    context: GateOverrideContextDto;
    operator: GateOperator;
  }): Promise<void> {
    try {
      const log = await this.gateAuditService.recordOverride({
        action: GateAuditAction.MANUAL_CHECKIN,
        direction: 'entry',
        sessionId: params.sessionId,
        plate: params.plate,
        cardUid: params.cardUid,
        ownerUserId: params.ownerUserId,
        operator: params.operator,
        context: params.context,
      });
      params.run.trace('MATCH', describeAuditLog(log), 'success');
    } catch (error) {
      params.run.fail('MATCH', (error as Error).message);
      throw error;
    }
  }

  private async manualCheckinWithCard(
    cardUid: string,
    plate: string,
    context: GateOverrideContextDto,
    operator: GateOperator,
  ): Promise<CardCheckinResponseDto> {
    const run = this.startGateRun('entry', cardUid);
    run.log('info', `Bảo vệ xác nhận tay thẻ ${cardUid}, biển số ${plate}`);

    run.step('CARD', 'running', 'Xác thực thẻ RFID');
    // resolveCard: lượt chạm điện thoại hiện trên màn giám sát với cardUid PHONE-<userId>,
    // bảo vệ xác nhận tay cho lượt đó giống hệt một thẻ thật
    const card = await this.resolveCard(cardUid);
    if (!card) {
      run.fail('CARD', VehicleCheckinErrorMessage.CARD_NOT_FOUND);
      throw new NotFoundException(VehicleCheckinErrorMessage.CARD_NOT_FOUND);
    }
    const cardOwner = await this.getCardOwnerInfo(card.userId);
    run.trace('CARD', describeCardOwner(card, cardOwner), 'success');

    run.step(
      'SESSION',
      'running',
      'Kiểm tra phiên đang mở của thẻ và tài khoản',
    );
    try {
      await this.assertNoActiveSession(card.cardUid, card.userId);
    } catch (error) {
      run.fail('SESSION', (error as Error).message);
      throw error;
    }
    run.trace(
      'SESSION',
      'Thẻ và tài khoản đều không có phiên đang mở',
      'success',
    );

    const vehicles = await this.vehicleCheckinRepository.findVehiclesByUserId(
      card.userId,
    );
    if (vehicles.length === 0) {
      run.fail('MATCH', VehicleCheckinErrorMessage.NO_REGISTERED_VEHICLE);
      throw new UnprocessableEntityException(
        VehicleCheckinErrorMessage.NO_REGISTERED_VEHICLE,
      );
    }

    run.step('AI', 'skipped', 'Bảo vệ nhập tay biển số - bỏ qua AI');
    run.step('MATCH', 'running', 'Đối chiếu với xe đã đăng ký');
    const matchedVehicle = vehicles.find((vehicle) =>
      samePlate(vehicle.plate, plate),
    );
    if (!matchedVehicle) {
      run.fail(
        'MATCH',
        `Biển ${plate} không thuộc chủ thẻ (xe đã đăng ký: ${vehicles.map((v) => v.plate).join(', ')})`,
      );
      throw new ForbiddenException(VehicleCheckinErrorMessage.PLATE_MISMATCH);
    }
    run.trace('MATCH', `Khớp xe ${matchedVehicle.plate}`, 'success');

    const cachedImage =
      await this.rfidRecognitionAttemptRepository.getLastImage(card.cardUid);

    const sessionId = randomUUID();
    await this.recordManualCheckin({
      run,
      sessionId,
      plate,
      cardUid: card.cardUid,
      ownerUserId: card.userId,
      context,
      operator,
    });
    const saved = await this.openSession({
      id: sessionId,
      vehicleId: matchedVehicle.id,
      userId: card.userId,
      plate,
      entryImage: cachedImage,
      cardUid: card.cardUid,
      trace: run.trace,
    });
    await this.rfidRecognitionAttemptRepository.clear(card.cardUid);

    this.mqttService.publish(
      VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_BARRIER_COMMAND,
      {
        action: 'OPEN',
        sessionId: saved.id,
        cardUid: card.cardUid,
        plate,
      },
    );
    run.step('BARRIER', 'running', 'Đã gửi lệnh mở barrier - chờ xe qua hết');

    this.gateMonitorGateway.broadcastEntryAttempt({
      cardUid: card.cardUid,
      outcome: 'MATCHED',
      attemptCount: 0,
      detectedPlate: plate,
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
      `[MANUAL OVERRIDE] Check-in thu cong the ${card.cardUid}, bien so nhan vien nhap: ${plate}`,
    );
    return {
      ...toParkingSessionResponseDto(saved),
      registeredPlate: matchedVehicle.plate,
    };
  }

  /**
   * Check-in thủ công không có thẻ: bảo vệ chỉ nhập biển số. Xe đã đăng ký thì gắn phiên cho chủ
   * xe (vẫn giữ luật 1 tài khoản 1 xe trong bãi), chưa đăng ký thì ghi nhận là khách vãng lai -
   * cùng cách xử lý với handleEntryEmergencyScan, chỉ khác biển số do người nhập thay vì AI đọc.
   */
  private async manualCheckinByPlate(
    rawPlate: string,
    context: GateOverrideContextDto,
    operator: GateOperator,
  ): Promise<CardCheckinResponseDto> {
    const plate = normalizePlate(rawPlate);
    const run = this.startGateRun('entry', null);
    run.log('info', `Bảo vệ nhập tay biển số ${plate}, không quẹt thẻ`);
    run.step('CARD', 'skipped', 'Không quẹt thẻ - bảo vệ nhập tay biển số');

    run.step('SESSION', 'running', 'Kiểm tra xe đã có phiên đang mở chưa');
    const parked =
      await this.vehicleCheckinRepository.findActiveSessionByNormalizedPlate(
        plate,
      );
    if (parked) {
      run.fail('SESSION', VehicleCheckinErrorMessage.PLATE_ALREADY_IN_LOT);
      throw new ConflictException(
        VehicleCheckinErrorMessage.PLATE_ALREADY_IN_LOT,
      );
    }

    let vehicle =
      await this.vehicleCheckinRepository.findVehicleByNormalizedPlateWithOwner(
        plate,
      );
    const ownerUserId =
      vehicle?.user && !vehicle.user.isDelete ? (vehicle.userId ?? null) : null;
    if (ownerUserId) {
      const byAccount =
        await this.vehicleCheckinRepository.findCurrentSessionByUserId(
          ownerUserId,
        );
      if (byAccount) {
        const blocking = { session: byAccount, blockedBy: 'ACCOUNT' as const };
        run.fail('SESSION', describeBlockingSession(blocking));
        throw new ConflictException(describeBlockingSession(blocking));
      }
    }
    run.trace('SESSION', 'Xe chưa có phiên đang mở', 'success');
    run.step('AI', 'skipped', 'Bảo vệ nhập tay biển số - bỏ qua AI');

    if (!vehicle) {
      vehicle = new Vehicle();
      vehicle.plate = plate;
      vehicle.userId = null;
      vehicle.isDefault = false;
      vehicle.isDelete = false;
      vehicle = await this.vehicleCheckinRepository.saveVehicle(vehicle);
    }
    const cardOwner = ownerUserId
      ? await this.getCardOwnerInfo(ownerUserId)
      : null;
    run.trace(
      'MATCH',
      cardOwner
        ? `Xe đã đăng ký của ${cardOwner.fullName ?? cardOwner.email}`
        : 'Xe chưa đăng ký - ghi nhận khách vãng lai',
      'success',
    );

    const entryImage = await this.captureGateImage(CameraType.ENTRY_GATE);
    const sessionId = randomUUID();
    await this.recordManualCheckin({
      run,
      sessionId,
      plate: vehicle.plate,
      cardUid: null,
      ownerUserId: cardOwner ? ownerUserId : null,
      context,
      operator,
    });
    const saved = await this.openSession({
      id: sessionId,
      vehicleId: vehicle.id,
      userId: cardOwner ? ownerUserId : null,
      plate: vehicle.plate,
      entryImage,
      cardUid: null,
      trace: run.trace,
    });

    this.mqttService.publish(
      VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_BARRIER_COMMAND,
      {
        action: 'OPEN',
        sessionId: saved.id,
        plate: saved.entryPlate,
        source: 'WEB_MANUAL_CHECKIN',
      },
    );
    run.step('BARRIER', 'running', 'Đã gửi lệnh mở barrier - chờ xe qua hết');

    this.gateMonitorGateway.broadcastEntryAttempt({
      cardUid: null,
      outcome: 'MATCHED',
      attemptCount: 0,
      detectedPlate: saved.entryPlate,
      entryImage: saved.entryImage ?? null,
      requiresEmergency: false,
      cardOwner,
      session: {
        id: saved.id,
        entryPlate: saved.entryPlate,
        entryTime: saved.entryTime.toISOString(),
      },
    });

    this.logger.warn(
      `[MANUAL OVERRIDE] Check-in thu cong khong the, bien so nhan vien nhap: ${plate}`,
    );
    return {
      ...toParkingSessionResponseDto(saved),
      registeredPlate: vehicle.plate,
    };
  }

  /**
   * Ảnh minh chứng cho lượt nhập tay: chụp không được cũng không chặn lượt, và chờ ngắn hơn
   * timeout của camera vì nhập tay thường là lúc camera đang lỗi - bảo vệ không thể đứng chờ.
   */
  private async captureGateImage(type: CameraType): Promise<string | null> {
    const camera = await this.vehicleCheckinRepository.findCameraByType(type);
    if (!camera?.ipCamera) {
      return null;
    }
    const buffer = await Promise.race([
      this.cameraCaptureService.capturePhoto(camera.ipCamera),
      new Promise<null>((resolve) =>
        setTimeout(() => resolve(null), MANUAL_CAPTURE_TIMEOUT_MS),
      ),
    ]);
    return buffer ? this.bufferToDataUri(buffer) : null;
  }
  // #endregion

  // #region Check-out tay (bảo vệ)
  /**
   * Check-out thủ công: tìm xe theo biển số nhân viên nhập, tính phí rồi rẽ 1 trong 4 nhánh:
   * - Khách đã đăng ký, còn gói hiệu lực: miễn phí, đóng phiên ngay.
   * - Khách đã đăng ký, hết gói, ví đủ tiền: trừ thẳng ví UniPark+, đóng phiên ngay.
   * - Khách đã đăng ký, hết gói, ví KHÔNG đủ: ghi nợ (Transaction PENDING, không đụng ví),
   *   vẫn đóng phiên ngay - khách đã có tài khoản định danh được nên không cần giữ xe lại.
   * - Khách vãng lai (userId=null, không ví): sinh QR SePay cho toàn bộ phí, session chuyển
   *   AWAITING_PAYMENT (CHƯA đóng) - chỉ thực sự CHECKED_OUT khi confirmSepayPayment xác nhận
   *   qua webhook.
   */
  async manualCheckoutOverride(
    dto: ManualCheckoutOverrideDto,
    operator: GateOperator,
  ): Promise<ManualCheckoutOverrideResponseDto> {
    const run = this.startGateRun('exit', dto.cardUid ?? null);
    run.log('info', `Bảo vệ xác nhận tay check-out biển số ${dto.plate}`);
    run.step(
      'CARD',
      'skipped',
      dto.cardUid
        ? `Thẻ ${dto.cardUid} - bảo vệ xử lý tay`
        : 'Không quẹt thẻ - bảo vệ nhập tay biển số',
    );

    run.step('SESSION', 'running', 'Tìm phiên đang gửi theo biển số');
    const normalized = normalizePlate(dto.plate);
    const vehicle =
      await this.vehicleCheckinRepository.findVehicleByNormalizedPlate(
        normalized,
      );
    if (!vehicle) {
      run.fail('SESSION', `Không tìm thấy xe ${dto.plate} trong hệ thống`);
      throw new NotFoundException(VehicleCheckinErrorMessage.VEHICLE_NOT_FOUND);
    }

    const session =
      await this.vehicleCheckinRepository.findActiveSessionByVehicleId(
        vehicle.id,
      );
    if (!session) {
      run.fail('SESSION', `Xe ${dto.plate} không có phiên nào đang gửi`);
      throw new NotFoundException(VehicleCheckinErrorMessage.SESSION_NOT_FOUND);
    }
    run.trace(
      'SESSION',
      `Phiên #${session.id} - vào lúc ${formatDateTime(session.entryTime)}`,
      'success',
    );
    run.step('AI', 'skipped', 'Bảo vệ nhập tay biển số - bỏ qua AI');

    // Xe đang báo mất: kể cả admin cũng phải kết luận báo mất trước, không mở tay được
    const hold = await this.checkExitHold(session.id, 'manual', {
      operatorUserId: operator.userId,
      plate: dto.plate,
    });
    if (hold) {
      const message = `${LostVehicleErrorMessage.VEHICLE_HELD} (mã ${hold.code})`;
      run.fail('MATCH', message);
      throw new ForbiddenException(message);
    }

    // Thẻ/điện thoại đi kèm chỉ được đóng phiên của chính chủ - không thì quẹt thẻ mình rồi gõ
    // biển xe người khác là lấy được xe người khác
    const credential = dto.cardUid ? await this.resolveCard(dto.cardUid) : null;
    if (
      credential &&
      session.userId !== credential.userId &&
      session.cardUid !== credential.cardUid
    ) {
      run.fail('MATCH', GateAuditErrorMessage.PLATE_NOT_OWNED_BY_CARD);
      throw new ForbiddenException(
        GateAuditErrorMessage.PLATE_NOT_OWNED_BY_CARD,
      );
    }
    const ownerUserId = session.userId ?? null;
    let auditLog;
    try {
      await this.gateAuditService.assertOverrideAllowed({
        direction: 'exit',
        context: dto,
        hasCredential: !!credential,
        ownerUserId,
        operator,
      });
      // Ghi trước khi đóng phiên: ghi hỏng thì phiên còn nguyên, bảo vệ bấm lại được
      auditLog = await this.gateAuditService.recordOverride({
        action: GateAuditAction.MANUAL_CHECKOUT,
        direction: 'exit',
        sessionId: session.id,
        plate: vehicle.plate,
        cardUid: credential?.cardUid ?? null,
        ownerUserId,
        operator,
        context: dto,
      });
    } catch (error) {
      run.fail('MATCH', (error as Error).message);
      throw error;
    }
    run.trace('MATCH', describeAuditLog(auditLog), 'success');

    // Có cardUid = submit này đi kèm 1 lượt quẹt thẻ lúc ra ở màn hình gộp checkin/checkout -
    // gắn ảnh đã cache từ lượt quét đó, publish lệnh mở barrier + báo WebSocket giống hệt
    // nhánh quẹt thẻ tự động (handleExitRfidScanned/matchPlateAndCheckout). Không có cardUid
    // (khách vãng lai gõ tay, hành vi cũ) thì không đổi gì thêm.
    let exitImage: string | undefined;
    if (dto.exitScanId) {
      const cached =
        await this.rfidRecognitionAttemptRepository.getExitScanImage(
          dto.exitScanId,
        );
      if (!cached) {
        throw new BadRequestException(
          'Anh emergency scan da het han, vui long bam nut scan lai',
        );
      }
      exitImage = cached;
    } else if (dto.cardUid) {
      exitImage =
        (await this.rfidRecognitionAttemptRepository.getLastImage(
          dto.cardUid,
          'exit',
        )) ?? undefined;
    }
    exitImage ??=
      (await this.captureGateImage(CameraType.EXIT_GATE)) ?? undefined;

    const outcome = await this.closeSession(session, {
      exitTime: new Date(),
      exitPlate: dto.plate,
      exitImage,
      trace: run.trace,
    });
    const { saved, fee, paymentMethod, referenceCode, qrCode, closeNow } =
      outcome;

    if (dto.cardUid) {
      await this.rfidRecognitionAttemptRepository.clear(dto.cardUid, 'exit');
    }
    if (dto.exitScanId) {
      await this.rfidRecognitionAttemptRepository.clearExitScanImage(
        dto.exitScanId,
      );
    }

    if (closeNow) {
      this.publishExitBarrierOpenCommand({
        sessionId: saved.id,
        plate: dto.plate,
        cardUid: dto.cardUid,
        source: 'WEB_MANUAL_CHECKOUT',
      });
      run.step('BARRIER', 'running', 'Đã gửi lệnh mở barrier - chờ xe qua hết');
    } else {
      run.step(
        'BARRIER',
        'running',
        'Chờ khách chuyển khoản SePay rồi mới mở barrier',
      );
    }

    // Chủ xe không có mặt bằng thẻ/điện thoại của mình thì phải được báo ngay
    if (!credential) {
      this.gateAuditService.notifyOwnerOfManualExit(auditLog);
    }

    // Luôn báo màn giám sát (cả khi không có thẻ) để cột ra hiện đúng ảnh và kết quả lượt này
    this.gateMonitorGateway.broadcastExitAttempt({
      cardUid: dto.cardUid ?? null,
      outcome: 'MATCHED',
      attemptCount: 0,
      detectedPlate: dto.plate,
      exitImage: saved.exitImage ?? null,
      requiresEmergency: false,
      cardOwner: ownerUserId ? await this.getCardOwnerInfo(ownerUserId) : null,
      session: toExitSessionInfo(outcome),
    });

    this.logger.warn(
      `[MANUAL OVERRIDE] Check-out thu cong xe ${vehicle.plate} (session ${session.id}), phi=${fee}, paymentMethod=${paymentMethod}`,
    );
    return {
      ...toParkingSessionResponseDto(saved),
      paymentMethod,
      coveredByPackage: outcome.coveredByPackage,
      charge: outcome.charge,
      reputationDiscount: outcome.reputationDiscount ?? 0,
      qrCode,
      referenceCode,
    };
  }

  private publishExitBarrierOpenCommand(params: {
    sessionId: string | number;
    plate: string;
    cardUid?: string;
    source:
      | 'WEB_MANUAL_CHECKOUT'
      | 'SEPAY_CONFIRMED'
      | 'EXIT_RFID_AI_MATCHED'
      | 'EXIT_EMERGENCY_SCAN'
      | 'EXIT_RESEND_LOST_COMMAND';
  }): void {
    this.mqttService.publish(VEHICLE_CHECKIN_MQTT_TOPICS.EXIT_BARRIER_COMMAND, {
      action: 'OPEN',
      sessionId: params.sessionId,
      plate: params.plate,
      ...(params.cardUid ? { cardUid: params.cardUid } : {}),
      source: params.source,
    });

    this.logger.log(
      `Sent exit barrier OPEN command for session=${params.sessionId}, plate=${params.plate}, source=${params.source}`,
    );
  }

  /** Màn TFT cổng ra hiện QR chuyển khoản cho khách vãng lai (Super Mini, xem iot-firmware). */
  private publishExitPaymentDisplay(
    saved: ParkingSession,
    result: CheckoutFeeResult,
  ): void {
    if (!result.qrPayload) {
      return;
    }
    this.mqttService.publish(VEHICLE_CHECKIN_MQTT_TOPICS.EXIT_PAYMENT_DISPLAY, {
      action: 'SHOW',
      sessionId: saved.id,
      plate: saved.exitPlate ?? saved.entryPlate,
      amount: result.fee,
      durationMinutes: saved.durationMinutes ?? 0,
      referenceCode: result.referenceCode,
      qr: result.qrPayload,
    });
  }
  // #endregion

  // #region Tính phí lượt ra
  /**
   * Tính phí rồi thu theo thứ tự gói → ví → nợ → QR. Nhánh nào cũng gọi `commit` (lưu phiên đã
   * đóng) bên trong transaction của chính khoản phí đó: trừ ví/ghi nợ và đóng phiên cùng thành
   * công hoặc cùng huỷ, phiên đã bị lượt khác đóng thì khoản phí lần này bị hoàn tác.
   */
  private async resolveCheckoutFee(
    session: ParkingSession,
    exitTime: Date,
    commit: CheckoutCommit,
    trace?: FlowTrace,
  ): Promise<CheckoutFeeResult> {
    const commitAlone = (result: CheckoutFeeResult) =>
      this.vehicleCheckinRepository.runInTransaction((manager) =>
        commit(manager, result),
      );
    const charge = await this.pricingService.calculateCharge(
      session.entryTime,
      exitTime,
    );
    trace?.(
      'PRICING',
      charge.isOvernight
        ? `Phí lượt ${formatVnd(charge.baseFee)} + phạt qua đêm ${formatVnd(charge.overnightPenalty)}`
        : `Phí lượt ${formatVnd(charge.baseFee)} (không qua đêm)`,
      charge.isOvernight ? 'warn' : 'info',
      { ...charge },
    );

    if (!session.userId) {
      // Khach vang lai: khong co vi - sinh QR SePay cho toan bo phi, giu xe lai cho thanh toan.
      const fee = charge.total;
      const referenceCode = generateReferenceCode();
      const { qrDataUrl, emvPayload } =
        await this.paymentService.generateParkingFeeQr(fee, referenceCode);
      trace?.('PAYMENT', `Khách vãng lai - sinh QR SePay ${formatVnd(fee)}`);
      const result: CheckoutFeeResult = {
        fee,
        charge,
        coveredByPackage: false,
        paymentMethod: CheckoutPaymentMethod.SEPAY_PENDING,
        referenceCode,
        qrCode: qrDataUrl,
        qrPayload: emvPayload,
        closeNow: false,
      };
      await commitAlone(result);
      return result;
    }
    const userId = session.userId;

    // Gói tháng chỉ miễn phí lượt - phạt qua đêm là vi phạm nên vẫn thu
    const coveredByPackage = await this.paymentService.hasActivePackage(userId);
    trace?.(
      'PACKAGE',
      coveredByPackage
        ? 'Có gói tháng còn hạn - miễn phí lượt'
        : 'Không có gói tháng - tính phí lượt',
      coveredByPackage ? 'success' : 'info',
    );
    const benefits = await this.reputationService.getBenefits(userId);
    const reputationDiscount = coveredByPackage
      ? 0
      : Math.round((charge.baseFee * benefits.feeDiscountPercent) / 100);
    if (reputationDiscount > 0) {
      trace?.(
        'PACKAGE',
        `Hạng uy tín ${benefits.label}: giảm ${benefits.feeDiscountPercent}% phí lượt (-${formatVnd(reputationDiscount)})`,
        'success',
      );
    }
    const fee =
      (coveredByPackage ? 0 : charge.baseFee - reputationDiscount) +
      charge.overnightPenalty;
    const base = { fee, charge, coveredByPackage, reputationDiscount };
    if (fee === 0) {
      const result: CheckoutFeeResult = {
        ...base,
        fee: 0,
        paymentMethod: CheckoutPaymentMethod.ACTIVE_PACKAGE,
        closeNow: true,
      };
      await commitAlone(result);
      trace?.('PAYMENT', 'Không phải trả gì', 'success');
      return result;
    }

    try {
      const result: CheckoutFeeResult = {
        ...base,
        paymentMethod: CheckoutPaymentMethod.WALLET_DEDUCTED,
        closeNow: true,
      };
      await this.paymentService.deductFromWallet(
        userId,
        fee,
        (manager, transaction) => {
          result.transactionId = transaction.id;
          return commit(manager, result);
        },
      );
      trace?.('PAYMENT', `Đã trừ ví ${formatVnd(fee)}`, 'success', {
        transactionId: result.transactionId,
      });
      return result;
    } catch (error) {
      if (!(error instanceof InsufficientBalanceException)) {
        throw error;
      }
      const outstanding =
        await this.paymentService.getOutstandingParkingDebt(userId);
      if (outstanding + fee > benefits.debtLimit) {
        const referenceCode = generateReferenceCode();
        const { qrDataUrl, emvPayload } =
          await this.paymentService.generateParkingFeeQr(fee, referenceCode);
        const result: CheckoutFeeResult = {
          ...base,
          paymentMethod: CheckoutPaymentMethod.SEPAY_PENDING,
          referenceCode,
          qrCode: qrDataUrl,
          qrPayload: emvPayload,
          closeNow: false,
        };
        await commitAlone(result);
        trace?.(
          'PAYMENT',
          `Ví không đủ, hạng ${benefits.label} chỉ được nợ ${formatVnd(benefits.debtLimit)} (đang nợ ${formatVnd(outstanding)}) - thu qua QR`,
          'warn',
        );
        return result;
      }
      const result: CheckoutFeeResult = {
        ...base,
        paymentMethod: CheckoutPaymentMethod.WALLET_DEBT,
        closeNow: true,
      };
      await this.paymentService.recordUnpaidParkingFee(
        userId,
        fee,
        (manager, transaction) => {
          result.transactionId = transaction.id;
          return commit(manager, result);
        },
      );
      trace?.('PAYMENT', `Ví không đủ - ghi nợ ${formatVnd(fee)}`, 'warn', {
        transactionId: result.transactionId,
      });
      return result;
    }
  }
  // #endregion

  // #region Mở / đóng phiên gửi xe
  /**
   * Mở 1 phiên gửi xe - dùng chung cho cổng tạo phiên, bảo vệ check-in tay, quẹt thẻ + AI và
   * trang test luồng của dev, để mọi đường vào ghi đúng cùng 1 kiểu bản ghi và cùng báo cho user.
   */
  async openSession(params: {
    /** Sinh sẵn khi cần ghi nhật ký can thiệp trước lúc mở phiên */
    id?: string;
    vehicleId: number;
    userId: number | null;
    plate: string;
    entryImage: string | null;
    cardUid?: string | null;
    entryTime?: Date;
    // Khách vãng lai: ảnh minh chứng + vector khuôn mặt làm "vé" cho lượt ra
    entryFaceImage?: string | null;
    faceEmbedding?: number[] | null;
    trace?: FlowTrace;
  }): Promise<ParkingSession> {
    const session = new ParkingSession();
    if (params.id) {
      session.id = params.id;
    }
    session.entryFaceImage = params.entryFaceImage ?? null;
    session.faceEmbedding = params.faceEmbedding ?? null;
    session.vehicleId = params.vehicleId;
    session.userId = params.userId;
    session.entryTime = params.entryTime ?? new Date();
    session.entryPlate = params.plate;
    session.exitPlate = null;
    session.entryImage = params.entryImage;
    session.exitImage = null;
    session.exitTime = null;
    session.feeToBePaid = null;
    if (params.cardUid) {
      session.cardUid = params.cardUid;
    }
    session.status = CheckinStatus.CHECKED_IN;

    let saved: ParkingSession;
    try {
      saved = await this.vehicleCheckinRepository.saveSession(session);
    } catch (error) {
      // UQ_parking_sessions_open_card_uid: 2 lượt quẹt song song cùng qua bước kiểm tra
      if ((error as { code?: string }).code === UNIQUE_VIOLATION) {
        params.trace?.(
          'SAVE',
          VehicleCheckinErrorMessage.CARD_ALREADY_PARKED,
          'error',
        );
        throw new ConflictException(
          VehicleCheckinErrorMessage.CARD_ALREADY_PARKED,
        );
      }
      throw error;
    }
    void this.parkingSlotService.publish();
    params.trace?.('SAVE', `Đã mở phiên #${saved.id}`, 'success', {
      sessionId: saved.id,
    });
    this.notifySessionStarted(saved);
    params.trace?.(
      'NOTIFY',
      saved.userId
        ? 'Đã gửi thông báo "Xe đã vào bãi"'
        : 'Khách vãng lai - không có ai để báo',
    );
    return saved;
  }

  /**
   * Đóng 1 phiên: tính phí (phí lượt + phạt qua đêm), trừ ví/ghi nợ/QR, lưu, báo cho user và
   * trừ điểm uy tín nếu qua đêm. Mọi đường ra (quẹt thẻ, bảo vệ, trang test của dev) đều đi qua
   * đây - việc riêng của từng đường (ảnh, barrier, WebSocket cổng) do nơi gọi tự làm.
   */
  async closeSession(
    session: ParkingSession,
    options: {
      exitTime: Date;
      exitPlate: string;
      exitImage?: string | null;
      trace?: FlowTrace;
    },
  ): Promise<CheckoutOutcome> {
    const { exitTime, trace } = options;
    // Lưới an toàn: mọi đường ra đều đi qua đây, kể cả đường sau này quên kiểm tra giữ xe
    const hold = await this.lostVehicleService.findActiveHold(session.id);
    if (hold) {
      trace?.('SAVE', `Xe đang có báo mất ${hold.code}`, 'error');
      throw new ForbiddenException(
        `${LostVehicleErrorMessage.VEHICLE_HELD} (mã ${hold.code})`,
      );
    }

    // Biến chứa thay vì `let`: TypeScript không theo được phép gán bên trong callback
    const closed: { session?: ParkingSession } = {};
    const commit: CheckoutCommit = async (manager, result) => {
      session.exitPlate = options.exitPlate;
      session.exitTime = exitTime;
      session.feeToBePaid = result.fee;
      session.overnightPenalty = result.charge.overnightPenalty
        ? result.charge.overnightPenalty.toFixed(2)
        : null;
      session.reputationDiscount = result.reputationDiscount
        ? result.reputationDiscount.toFixed(2)
        : null;
      session.checkoutPaymentMethod = result.paymentMethod;
      session.paymentTransactionId = result.transactionId ?? null;
      session.durationMinutes = this.calculateDurationMinutes(
        session.entryTime,
        exitTime,
      );
      session.status = result.closeNow
        ? CheckinStatus.CHECKED_OUT
        : CheckinStatus.AWAITING_PAYMENT;
      if (result.referenceCode) {
        session.paymentReferenceCode = result.referenceCode;
      }
      if (options.exitImage !== undefined) {
        session.exitImage = options.exitImage;
      }
      closed.session = await this.vehicleCheckinRepository.saveClosingSession(
        manager,
        session,
      );
    };
    const result = await this.resolveCheckoutFee(
      session,
      exitTime,
      commit,
      trace,
    );
    if (!closed.session) {
      throw new Error(`Phiên ${session.id} chưa được lưu sau khi thu phí`);
    }
    const saved = closed.session;
    void this.parkingSlotService.publish();
    trace?.(
      'SAVE',
      saved.status === CheckinStatus.CHECKED_OUT
        ? `Đã đóng phiên #${saved.id}`
        : `Phiên #${saved.id} chờ thanh toán SePay`,
      saved.status === CheckinStatus.CHECKED_OUT ? 'success' : 'warn',
    );
    if (result.paymentMethod === CheckoutPaymentMethod.SEPAY_PENDING) {
      this.publishExitPaymentDisplay(saved, result);
    }

    const reputationPenalty = await this.updateReputationAfterCheckout(
      saved,
      result,
      trace,
    );

    this.notifySessionEnded(saved);
    trace?.(
      'NOTIFY',
      saved.userId && saved.status === CheckinStatus.CHECKED_OUT
        ? 'Đã gửi thông báo "Xe đã rời bãi"'
        : 'Không gửi thông báo (khách vãng lai / chờ thanh toán)',
    );

    return { ...result, saved, reputationPenalty };
  }

  /** Qua đêm thì trừ điểm, lượt sạch thì cộng. Lỗi ghi điểm không được làm hỏng lượt ra đã trừ tiền. */
  private async updateReputationAfterCheckout(
    session: ParkingSession,
    result: CheckoutFeeResult,
    trace?: FlowTrace,
  ): Promise<ReputationPenalty | null> {
    if (!session.userId || session.status !== CheckinStatus.CHECKED_OUT) {
      trace?.('REPUTATION', 'Không đổi điểm uy tín');
      return null;
    }
    try {
      const event = result.charge.isOvernight
        ? await this.reputationService.ghiNhanSuKien({
            userId: session.userId,
            loaiSuKien: ReputationEventType.OVERNIGHT_STAY,
            ghiChu:
              `Gửi xe qua đêm: vào ${formatDateTime(session.entryTime)}, ` +
              `ra ${formatDateTime(session.exitTime ?? new Date())}`,
          })
        : result.paymentMethod === CheckoutPaymentMethod.WALLET_DEBT
          ? null
          : await this.reputationService.awardCleanCheckout(session.userId);
      if (!event) {
        trace?.('REPUTATION', 'Không đổi điểm uy tín');
        return null;
      }
      const delta = event.pointsAfter - event.pointsBefore;
      trace?.(
        'REPUTATION',
        `${delta >= 0 ? 'Cộng' : 'Trừ'} ${Math.abs(delta)} điểm uy tín (${event.pointsBefore} → ${event.pointsAfter})`,
        delta >= 0 ? 'success' : 'warn',
      );
      return {
        points: event.impactPoints,
        pointsBefore: event.pointsBefore,
        pointsAfter: event.pointsAfter,
      };
    } catch (error) {
      this.logger.error(
        `Ghi điểm uy tín thất bại session=${session.id}: ${(error as Error).message}`,
      );
      trace?.('REPUTATION', 'Ghi điểm uy tín thất bại', 'error');
      return null;
    }
  }
  // #endregion

  // #region Thanh toán khách vãng lai
  async confirmSepayPayment(
    referenceCode: string,
    transferAmount: number,
    payload: SepayWebhookPayloadDto,
  ): Promise<boolean> {
    const saved = await this.vehicleCheckinRepository.confirmGuestPayment(
      referenceCode,
      transferAmount,
      String(payload.id),
      payload as unknown as Record<string, unknown>,
    );
    if (!saved) return false;
    this.releaseGuestExit(saved);
    return true;
  }

  async confirmCashPayment(
    sessionId: string,
    actorId: number,
  ): Promise<GuestCashPaymentResponseDto> {
    const saved =
      await this.vehicleCheckinRepository.confirmGuestCashPayment(sessionId);
    if (!saved) {
      throw new ConflictException(
        VehicleCheckinErrorMessage.GUEST_SESSION_NOT_AWAITING_PAYMENT,
      );
    }
    this.logger.log(
      `Bảo vệ #${actorId} xác nhận thu tiền mặt phiên #${saved.id}`,
    );
    this.releaseGuestExit(saved);
    return {
      sessionId: saved.id,
      amount: Number(saved.feeCharged ?? 0),
      referenceCode: saved.paymentReferenceCode ?? null,
    };
  }

  async findLastGuestPaymentMethod(
    plate: string,
  ): Promise<GuestPaymentHintDto> {
    const method =
      await this.vehicleCheckinRepository.findLastGuestPaymentMethod(
        normalizePlate(plate),
      );
    return { method };
  }

  private releaseGuestExit(saved: ParkingSession): void {
    void this.parkingSlotService
      .publish()
      .catch((error: unknown) =>
        this.logger.warn('Không cập nhật được chỗ trống sau thanh toán', error),
      );
    const effects = [
      () =>
        this.publishExitBarrierOpenCommand({
          sessionId: saved.id,
          plate: saved.exitPlate ?? saved.entryPlate,
          cardUid: saved.cardUid ?? undefined,
          // Super Mini v1 chỉ tắt mã QR khi thấy nguồn này, dùng chung cho cả tiền mặt
          source: 'SEPAY_CONFIRMED',
        }),
      () =>
        this.gateMonitorGateway.broadcastCheckoutPaymentConfirmed({
          sessionId: saved.id,
          referenceCode: saved.paymentReferenceCode ?? '',
          exitPlate: saved.exitPlate ?? saved.entryPlate,
        }),
    ];
    for (const effect of effects) {
      try {
        effect();
      } catch (error) {
        this.logger.warn('Không phát được sự kiện sau thanh toán', error);
      }
    }
  }
  // #endregion

  // #region Thẻ RFID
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
    // UID tái sử dụng (thẻ báo mất được nhặt lại) không được mang trạng thái khoá/mất của chủ cũ
    card.lockedAt = null;
    card.lostAt = null;
    card.issuedAt = new Date();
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
  // #endregion

  // #region Quẹt thẻ cổng vào
  /**
   * Luồng tự động qua MQTT: firmware chỉ publish cardUid khi quẹt thẻ (không kèm ảnh).
   * Core tự tìm camera cổng vào, chụp ảnh, rồi mới đối chiếu biển số. Từng bước được phát lên
   * /ws/gate-monitor để màn giám sát vẽ tiến trình; mọi nhánh từ chối đều báo DENY để firmware
   * về trạng thái rảnh ngay, khách quẹt lại được luôn thay vì chờ hết timeout.
   */
  async handleRfidScanned(cardUid: string): Promise<void> {
    this.logger.log(`[ENTRY RFID] Bat dau xu ly cardUid=${cardUid}`);
    const run = this.startGateRun('entry', cardUid);
    try {
      const outcome = await this.runEntryFlow(run, cardUid);
      if (outcome !== 'MATCHED') {
        this.logger.warn(
          `Tu choi mo barrier cong vao cho the ${cardUid}: ${outcome}`,
        );
        this.publishGateDeny('entry', cardUid, outcome);
      }
    } catch (error) {
      run.fail(run.currentStep, `Lỗi hệ thống: ${(error as Error).message}`);
      this.publishGateDeny('entry', cardUid, 'SYSTEM_ERROR');
      throw error;
    }
  }

  private async runEntryFlow(run: FlowRun, cardUid: string): Promise<string> {
    run.log('info', `Quẹt thẻ ${cardUid} ở cổng vào`);
    run.step('CARD', 'running', 'Xác thực thẻ RFID');
    const card = await this.findPhysicalCard(cardUid);
    if (!card) {
      run.fail('CARD', VehicleCheckinErrorMessage.CARD_NOT_FOUND);
      return 'CARD_NOT_FOUND';
    }
    const cardOwner = await this.getCardOwnerInfo(card.userId);
    run.trace('CARD', describeCardOwner(card, cardOwner), 'success');

    const result = await this.runEntryForCard(run, card, cardOwner);
    return result.outcome;
  }

  private async isRestricted(run: FlowRun, userId: number): Promise<boolean> {
    const benefits = await this.reputationService.getBenefits(userId);
    if (!benefits.requiresGuardApproval) return false;
    run.fail(
      'CARD',
      `Chủ thẻ ở hạng uy tín ${benefits.label} - bảo vệ kiểm tra rồi xác nhận ở tab Thủ công`,
    );
    return true;
  }

  /** Phần chung của lượt VÀO sau khi đã biết thẻ - thẻ RFID thật hoặc thẻ ảo của điện thoại. */
  private async runEntryForCard(
    run: FlowRun,
    card: RfidCard,
    cardOwner: GateMonitorCardOwner | null,
  ): Promise<GateRunResult> {
    const { cardUid } = card;
    if (await this.isRestricted(run, card.userId)) {
      this.gateMonitorGateway.broadcastEntryAttempt({
        cardUid,
        outcome: 'LOW_REPUTATION',
        attemptCount: 0,
        detectedPlate: null,
        entryImage: null,
        requiresEmergency: false,
        cardOwner,
      });
      return { outcome: PhoneTapOutcome.LOW_REPUTATION };
    }
    run.step(
      'SESSION',
      'running',
      'Kiểm tra phiên đang mở của thẻ và tài khoản',
    );
    const blocking = await this.findBlockingSession(cardUid, card.userId);
    if (blocking) {
      const { session: activeSession, blockedBy } = blocking;
      if (
        blockedBy === 'CARD' &&
        activeSession.userId === card.userId &&
        activeSession.status === CheckinStatus.CHECKED_IN &&
        this.isAwaitingBarrier(
          activeSession.entryConfirmedAt,
          activeSession.entryTime,
        )
      ) {
        const plate = await this.resendLostBarrierCommand(
          run,
          'entry',
          card,
          activeSession,
          activeSession.entryPlate,
        );
        if (plate) {
          this.gateMonitorGateway.broadcastEntryAttempt({
            cardUid,
            outcome: 'MATCHED',
            attemptCount: 0,
            detectedPlate: plate,
            entryImage: null,
            requiresEmergency: false,
            cardOwner,
            session: {
              id: activeSession.id,
              entryPlate: activeSession.entryPlate,
              entryTime: activeSession.entryTime.toISOString(),
            },
          });
          return {
            outcome: 'MATCHED',
            session: activeSession,
            detectedPlate: plate,
          };
        }
      }
      run.fail('SESSION', describeBlockingSession(blocking));
      this.gateMonitorGateway.broadcastEntryAttempt({
        cardUid,
        outcome: 'ALREADY_PARKED',
        attemptCount: 0,
        detectedPlate: null,
        entryImage: null,
        requiresEmergency: false,
        cardOwner,
        activeSession: {
          id: activeSession.id,
          entryPlate: activeSession.entryPlate,
          entryTime: activeSession.entryTime.toISOString(),
        },
        blockedBy,
      });
      return { outcome: 'ALREADY_PARKED', session: activeSession };
    }
    run.trace(
      'SESSION',
      'Thẻ và tài khoản đều không có phiên đang mở',
      'success',
    );

    const vehicles = await this.vehicleCheckinRepository.findVehiclesByUserId(
      card.userId,
    );
    this.logger.log(
      `[ENTRY RFID] userId=${card.userId} co ${vehicles.length} xe dang ky`,
    );
    if (vehicles.length === 0) {
      run.fail('MATCH', VehicleCheckinErrorMessage.NO_REGISTERED_VEHICLE);
      return { outcome: 'NO_REGISTERED_VEHICLE' };
    }

    const photo = await this.captureGatePhoto(run, CameraType.ENTRY_GATE);
    if (!photo) {
      return { outcome: 'CAMERA_ERROR' };
    }
    this.logger.log(
      `[ENTRY RFID] Da chup anh cong vao, bytes=${photo.buffer.length}`,
    );

    const result = await this.matchPlateAndCheckin(
      card,
      vehicles,
      { buffer: photo.buffer, originalname: 'entry-capture.jpg' },
      run,
      photo.ipCamera,
    );
    this.logger.log(
      `[ENTRY RFID] Ket qua AI/checkin cardUid=${cardUid}: ${result.outcome}`,
    );
    switch (result.outcome) {
      case 'MATCHED':
        return {
          outcome: 'MATCHED',
          session: result.session,
          detectedPlate: result.session.entryPlate,
        };
      case 'PLATE_MISMATCH':
        return result;
      case 'AI_LOW_CONFIDENCE':
        return { ...result, detectedPlate: null };
    }
  }
  // #endregion

  // #region Quẹt thẻ cổng ra
  /**
   * Luồng tự động qua MQTT lúc RA: firmware chỉ publish cardUid khi quẹt thẻ ở đầu đọc cổng ra
   * (không kèm ảnh). Core tự tìm phiên đang mở của đúng thẻ đó, chụp ảnh từ camera EXIT_GATE,
   * rồi mới đối chiếu biển số - mô phỏng đúng handleRfidScanned phía trên.
   */
  async handleExitRfidScanned(cardUid: string): Promise<void> {
    const run = this.startGateRun('exit', cardUid);
    try {
      const outcome = await this.runExitFlow(run, cardUid);
      if (outcome !== 'MATCHED') {
        this.logger.warn(
          `Tu choi mo barrier cong ra cho the ${cardUid}: ${outcome}`,
        );
        this.publishGateDeny('exit', cardUid, outcome);
      }
    } catch (error) {
      run.fail(run.currentStep, `Lỗi hệ thống: ${(error as Error).message}`);
      this.publishGateDeny('exit', cardUid, 'SYSTEM_ERROR');
      throw error;
    }
  }

  private async runExitFlow(run: FlowRun, cardUid: string): Promise<string> {
    run.log('info', `Quẹt thẻ ${cardUid} ở cổng ra`);
    run.step('CARD', 'running', 'Xác thực thẻ RFID');
    const card = await this.findPhysicalCard(cardUid);
    if (!card) {
      run.fail('CARD', VehicleCheckinErrorMessage.CARD_NOT_FOUND);
      return 'CARD_NOT_FOUND';
    }
    const cardOwner = await this.getCardOwnerInfo(card.userId);
    run.trace('CARD', describeCardOwner(card, cardOwner), 'success');

    const result = await this.runExitForCard(run, card, cardOwner);
    return result.outcome;
  }

  /** Phần chung của lượt RA sau khi đã biết thẻ - thẻ RFID thật hoặc thẻ ảo của điện thoại. */
  private async runExitForCard(
    run: FlowRun,
    card: RfidCard,
    cardOwner: GateMonitorCardOwner | null,
  ): Promise<GateRunResult> {
    if (await this.isRestricted(run, card.userId)) {
      this.gateMonitorGateway.broadcastExitAttempt({
        cardUid: card.cardUid,
        outcome: 'LOW_REPUTATION',
        attemptCount: 0,
        detectedPlate: null,
        exitImage: null,
        requiresEmergency: false,
        cardOwner,
      });
      return { outcome: PhoneTapOutcome.LOW_REPUTATION };
    }
    run.step('SESSION', 'running', 'Tìm phiên đang gửi của thẻ');
    const session = await this.findExitSession(card);
    if (!session) {
      const resent = await this.resendLostExitBarrier(run, card, cardOwner);
      if (resent) {
        return resent;
      }
      run.fail(
        'SESSION',
        parsePhoneCredential(card.cardUid) !== null
          ? 'Tài khoản này không có xe nào đang gửi trong bãi'
          : 'Thẻ này không có xe nào đang gửi trong bãi',
      );
      return { outcome: 'SESSION_NOT_FOUND' };
    }
    run.trace(
      'SESSION',
      `Phiên #${session.id} - biển ${session.entryPlate}, vào lúc ${formatDateTime(session.entryTime)}`,
      'success',
    );

    const hold = await this.checkExitHold(
      session.id,
      parsePhoneCredential(card.cardUid) !== null ? 'phone' : 'card',
      { plate: session.entryPlate },
    );
    if (hold) {
      run.fail(
        'SESSION',
        `Xe đang có báo mất ${hold.code} - giữ người lấy xe, bảo vệ tới kiểm tra`,
      );
      this.gateMonitorGateway.broadcastExitAttempt({
        cardUid: card.cardUid,
        outcome: 'VEHICLE_HELD',
        attemptCount: 0,
        detectedPlate: session.entryPlate,
        exitImage: null,
        requiresEmergency: false,
        cardOwner,
        lostReportCode: hold.code,
      });
      return { outcome: PhoneTapOutcome.VEHICLE_HELD };
    }

    const photo = await this.captureGatePhoto(run, CameraType.EXIT_GATE);
    if (!photo) {
      return { outcome: 'CAMERA_ERROR' };
    }

    const result = await this.matchPlateAndCheckout(
      card,
      cardOwner,
      session,
      { buffer: photo.buffer, originalname: 'exit-capture.jpg' },
      run,
      photo.ipCamera,
    );
    switch (result.outcome) {
      case 'MATCHED':
        return {
          outcome: 'MATCHED',
          session: result.checkout.saved,
          checkout: result.checkout,
          detectedPlate: result.checkout.saved.exitPlate ?? null,
        };
      case 'PLATE_MISMATCH':
        return result;
      case 'AI_LOW_CONFIDENCE':
        return { ...result, detectedPlate: null };
    }
  }
  // #endregion

  // #region Gửi lại lệnh barrier
  /**
   * Phiên đã lưu (vào) hoặc đã đóng (ra) mà firmware chưa từng báo CLOSED cho phiên đó, và
   * mới xảy ra trong vài phút: lệnh OPEN nhiều khả năng đã rơi ở chặng broker -> ESP32 (QoS 0).
   */
  private isAwaitingBarrier(
    confirmedAt: Date | null | undefined,
    at: Date | null | undefined,
  ): boolean {
    return (
      !confirmedAt &&
      !!at &&
      Date.now() - new Date(at).getTime() <= LOST_BARRIER_RESEND_WINDOW_MS
    );
  }

  /**
   * Gửi lại lệnh mở barrier của một phiên đã có, khi người dùng chạm lại vì barrier không mở.
   * Chỉ gửi khi camera đọc lại được đúng biển của phiên (cùng ngưỡng tin cậy như lượt thường):
   * không mở phiên mới, không thu phí lần hai, không ghi điểm uy tín lần hai.
   * Trả biển đọc được khi đã gửi lại lệnh, null khi không xác nhận được.
   */
  private async resendLostBarrierCommand(
    run: FlowRun,
    direction: GateDirection,
    card: RfidCard,
    session: ParkingSession,
    expectedPlate: string,
  ): Promise<string | null> {
    run.trace(
      'SESSION',
      `Phiên #${session.id} vừa ${direction === 'entry' ? 'mở' : 'đóng'} nhưng barrier chưa báo đã đóng - kiểm tra biển để gửi lại lệnh mở`,
      'warn',
    );
    const photo = await this.captureGatePhoto(
      run,
      direction === 'entry' ? CameraType.ENTRY_GATE : CameraType.EXIT_GATE,
    );
    if (!photo) {
      return null;
    }
    const result = await this.aiRecognitionService.recognizePlate({
      buffer: photo.buffer,
      originalname: `${direction}-resend.jpg`,
    });
    if (
      !this.isAcceptedPlate(result) ||
      !samePlate(expectedPlate, result.plate_text)
    ) {
      run.trace(
        'MATCH',
        `Không xác nhận được biển ${expectedPlate} - không gửi lại lệnh mở`,
        'warn',
      );
      return null;
    }
    run.trace(
      'MATCH',
      `Biển ${result.plate_text} khớp phiên #${session.id}`,
      'success',
    );

    if (direction === 'entry') {
      this.mqttService.publish(
        VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_BARRIER_COMMAND,
        {
          action: 'OPEN',
          sessionId: session.id,
          cardUid: card.cardUid,
          plate: result.plate_text,
          source: 'ENTRY_RESEND_LOST_COMMAND',
        },
      );
    } else {
      this.publishExitBarrierOpenCommand({
        sessionId: session.id,
        plate: result.plate_text,
        cardUid: card.cardUid,
        source: 'EXIT_RESEND_LOST_COMMAND',
      });
    }
    run.step(
      'BARRIER',
      'running',
      `Đã gửi lại lệnh mở barrier của phiên #${session.id} - chờ xe qua hết`,
    );
    this.logger.warn(
      `[${direction.toUpperCase()}] Gui lai lenh OPEN bi mat cho session ${session.id}, the ${card.cardUid}`,
    );
    return result.plate_text;
  }

  /** Lượt ra: không còn phiên mở nhưng vừa đóng phiên mà barrier chưa mở - gửi lại lệnh, không thu phí lại. */
  private async resendLostExitBarrier(
    run: FlowRun,
    card: RfidCard,
    cardOwner: GateMonitorCardOwner | null,
  ): Promise<GateRunResult | null> {
    const recent =
      await this.vehicleCheckinRepository.findRecentUnconfirmedExit(
        card.userId,
        new Date(Date.now() - LOST_BARRIER_RESEND_WINDOW_MS),
      );
    if (!recent?.exitPlate) {
      return null;
    }
    const plate = await this.resendLostBarrierCommand(
      run,
      'exit',
      card,
      recent,
      recent.exitPlate,
    );
    if (!plate) {
      return null;
    }
    this.gateMonitorGateway.broadcastExitAttempt({
      cardUid: card.cardUid,
      outcome: 'MATCHED',
      attemptCount: 0,
      detectedPlate: plate,
      exitImage: recent.exitImage ?? null,
      requiresEmergency: false,
      cardOwner,
    });
    return { outcome: 'MATCHED', session: recent, detectedPlate: plate };
  }
  // #endregion

  // #region Tìm phiên ra, chụp ảnh cổng
  /**
   * Phiên cho lượt RA: theo THẺ trước (như cũ). Vào bằng cách này, ra bằng cách kia (vào quẹt
   * thẻ, ra chạm điện thoại hoặc ngược lại) thì card_uid của phiên không khớp - khi đó lấy phiên
   * đang gửi của chính tài khoản. Thẻ thật chỉ được nhận thêm phiên mà chính chủ thẻ đã vào bằng
   * điện thoại hoặc vào không thẻ (bảo vệ nhập biển số): thẻ vừa đổi chủ không được ra hộ xe vào
   * bằng thẻ khác.
   */
  private async findExitSession(
    card: RfidCard,
  ): Promise<ParkingSession | null> {
    const byCard =
      await this.vehicleCheckinRepository.findActiveSessionByCardUid(
        card.cardUid,
      );
    if (byCard) {
      return byCard;
    }
    const byAccount =
      await this.vehicleCheckinRepository.findCurrentSessionByUserId(
        card.userId,
      );
    if (!byAccount) {
      return null;
    }
    const isPhone = parsePhoneCredential(card.cardUid) !== null;
    const enteredByOwnPhone =
      parsePhoneCredential(byAccount.cardUid) === card.userId;
    return isPhone || enteredByOwnPhone || !byAccount.cardUid
      ? byAccount
      : null;
  }

  /** Chụp ảnh từ camera của cổng - lỗi thì tô đỏ bước AI (chưa có ảnh thì AI không chạy được). */
  private async captureGatePhoto(
    run: FlowRun,
    type: CameraType,
  ): Promise<{ buffer: Buffer; ipCamera: string } | null> {
    const label = type === CameraType.ENTRY_GATE ? 'cổng vào' : 'cổng ra';
    run.step('AI', 'running', `Chụp ảnh camera ${label}`);
    const camera = await this.vehicleCheckinRepository.findCameraByType(type);
    if (!camera?.ipCamera) {
      this.logger.error(`Chua cau hinh CameraConfig.ipCamera cho ${type}`);
      run.fail('AI', `Chưa cấu hình camera ${label}`);
      return null;
    }

    const buffer = await this.cameraCaptureService.capturePhoto(
      camera.ipCamera,
    );
    if (!buffer) {
      // CameraCaptureService da log chi tiet loi
      run.fail('AI', `Không chụp được ảnh từ camera ${label}`);
      return null;
    }
    return { buffer, ipCamera: camera.ipCamera };
  }

  private async recognizeGatePlate(
    image: RecognizableImage,
    expected: string[],
    run?: FlowRun,
    ipCamera?: string,
  ): Promise<PlateRecognitionResult> {
    const result = await this.aiRecognitionService.recognizePlate(image);
    if (!ipCamera || !run) return result;

    try {
      const confirmed = await confirmGatePlate(
        { result, buffer: image.buffer },
        {
          expected,
          minConfidence: this.getMinPlateConfidence(),
          budgetMs:
            this.configService.get<number>('GATE_PLATE_RETRY_BUDGET_MS') ??
            10000,
          capture: (remaining) => {
            run.log('warn', 'Chụp thêm ảnh để xác nhận biển số', 'AI');
            return this.cameraCaptureService.capturePhoto(ipCamera, remaining);
          },
          recognize: (buffer, remaining) =>
            this.aiRecognitionService.recognizePlate(
              { buffer, originalname: image.originalname },
              remaining,
            ),
        },
      );
      if (confirmed.result === result) return result;
      run.log('success', 'Hai ảnh bổ sung xác nhận cùng biển số', 'AI');
      return {
        ...confirmed.result,
        annotated_image:
          confirmed.result.annotated_image ??
          this.bufferToDataUri(confirmed.buffer),
      };
    } catch {
      // Preserve the first failure and count this scan only once.
      run.log('warn', 'Không thể xác nhận bằng ảnh bổ sung', 'AI');
      return result;
    }
  }
  // #endregion

  // #region Nút quét khẩn cấp
  /**
   * So biển số AI đọc được lúc ra với ĐÚNG entryPlate của phiên đang mở (không so với toàn bộ
   * xe đã đăng ký của chủ thẻ như lúc vào) - câu hỏi lúc ra là "có đúng xe đang trong bãi
   * không", khác câu hỏi lúc vào ("xe này có phải của chủ thẻ không").
   */
  async handleEntryEmergencyScan(requestId?: string): Promise<void> {
    const recognition = await this.captureAndRecognizeFromGate({
      cameraType: CameraType.ENTRY_GATE,
      originalname: 'entry-emergency-capture.jpg',
      context: 'ENTRY EMERGENCY SCAN',
      requestId,
    });

    if (!this.isAcceptedPlate(recognition.result)) {
      this.broadcastEntryEmergencyScanFailed(recognition.image);
      return;
    }

    const detectedPlate = recognition.result.plate_text;
    const normalized = normalizePlate(detectedPlate);
    let vehicle =
      await this.vehicleCheckinRepository.findVehicleByNormalizedPlateWithOwner(
        normalized,
      );

    if (!vehicle) {
      vehicle = new Vehicle();
      vehicle.plate = detectedPlate;
      vehicle.userId = null;
      vehicle.isDefault = false;
      vehicle.isDelete = false;
      vehicle = await this.vehicleCheckinRepository.saveVehicle(vehicle);
    }

    const ownerUserId =
      vehicle.user && vehicle.user.isDelete ? null : (vehicle.userId ?? null);
    const cardOwner = ownerUserId
      ? await this.getCardOwnerInfo(ownerUserId)
      : null;

    const saved = await this.openSession({
      vehicleId: vehicle.id,
      userId: cardOwner ? ownerUserId : null,
      plate: detectedPlate,
      entryImage: recognition.image,
      cardUid: null,
    });
    await this.gateAuditService.recordEmergencyScan({
      direction: 'entry',
      sessionId: saved.id,
      plate: detectedPlate,
      ownerUserId: saved.userId ?? null,
    });

    this.mqttService.publish(
      VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_BARRIER_COMMAND,
      {
        action: 'OPEN',
        sessionId: saved.id,
        plate: detectedPlate,
        source: 'ENTRY_EMERGENCY_SCAN',
      },
    );

    this.gateMonitorGateway.broadcastEntryAttempt({
      cardUid: null,
      outcome: 'MATCHED',
      attemptCount: 0,
      detectedPlate,
      entryImage: saved.entryImage ?? null,
      requiresEmergency: false,
      cardOwner,
      session: {
        id: saved.id,
        entryPlate: saved.entryPlate,
        entryTime: saved.entryTime.toISOString(),
      },
    });
    this.logger.log(
      `[ENTRY EMERGENCY SCAN] requestId=${requestId ?? '-'} plate=${detectedPlate} confidence=${recognition.result.confidence}`,
    );
  }

  async handleExitEmergencyScan(requestId?: string): Promise<void> {
    const recognition = await this.captureAndRecognizeFromGate({
      cameraType: CameraType.EXIT_GATE,
      originalname: 'exit-emergency-capture.jpg',
      context: 'EXIT EMERGENCY SCAN',
      requestId,
    });

    if (!this.isAcceptedPlate(recognition.result)) {
      this.broadcastExitEmergencyScanFailed(recognition.image);
      return;
    }

    const detectedPlate = recognition.result.plate_text;
    const session =
      await this.vehicleCheckinRepository.findActiveSessionByNormalizedPlate(
        normalizePlate(detectedPlate),
      );

    if (!session) {
      this.gateMonitorGateway.broadcastExitAttempt({
        cardUid: null,
        outcome: 'SESSION_NOT_FOUND',
        attemptCount: 0,
        detectedPlate,
        exitImage: recognition.image,
        requiresEmergency: true,
        cardOwner: null,
      });
      this.logger.warn(
        `[EXIT EMERGENCY SCAN] Khong tim thay session dang gui cho bien so ${detectedPlate}`,
      );
      return;
    }

    const cardOwner = session.userId
      ? await this.getCardOwnerInfo(session.userId)
      : null;
    const hold = await this.checkExitHold(session.id, 'emergency', {
      plate: detectedPlate,
    });
    if (hold) {
      this.gateMonitorGateway.broadcastExitAttempt({
        cardUid: null,
        outcome: 'VEHICLE_HELD',
        attemptCount: 0,
        detectedPlate,
        exitImage: recognition.image,
        requiresEmergency: false,
        cardOwner,
        lostReportCode: hold.code,
      });
      return;
    }
    const outcome = await this.closeSession(session, {
      exitTime: new Date(),
      exitPlate: detectedPlate,
      exitImage: recognition.image,
    });
    const { saved, fee, paymentMethod, referenceCode, qrCode, closeNow } =
      outcome;
    // Xe ra chỉ bằng biển số AI đọc, không thẻ/điện thoại - chủ xe phải biết
    const auditLog = await this.gateAuditService.recordEmergencyScan({
      direction: 'exit',
      sessionId: saved.id,
      plate: detectedPlate,
      ownerUserId: saved.userId ?? null,
    });
    if (auditLog) {
      this.gateAuditService.notifyOwnerOfManualExit(auditLog);
    }

    if (closeNow) {
      this.publishExitBarrierOpenCommand({
        sessionId: saved.id,
        plate: detectedPlate,
        cardUid: saved.cardUid ?? undefined,
        source: 'EXIT_EMERGENCY_SCAN',
      });
    }

    this.gateMonitorGateway.broadcastExitAttempt({
      cardUid: saved.cardUid ?? null,
      outcome: 'MATCHED',
      attemptCount: 0,
      detectedPlate,
      exitImage: saved.exitImage ?? null,
      requiresEmergency: false,
      cardOwner,
      session: {
        id: saved.id,
        entryTime: saved.entryTime.toISOString(),
        exitPlate: saved.exitPlate!,
        exitTime: saved.exitTime!.toISOString(),
        feeToBePaid: saved.feeToBePaid,
        paymentMethod,
        paymentTransactionId: saved.paymentTransactionId ?? undefined,
        durationMinutes: saved.durationMinutes ?? undefined,
        qrCode,
        referenceCode,
        coveredByPackage: outcome.coveredByPackage,
        charge: outcome.charge,
      },
    });
    this.logger.log(
      `[EXIT EMERGENCY SCAN] requestId=${requestId ?? '-'} plate=${detectedPlate} confidence=${recognition.result.confidence}, phi=${fee}, paymentMethod=${paymentMethod}`,
    );
  }

  private async captureAndRecognizeFromGate(params: {
    cameraType: CameraType;
    originalname: string;
    context: string;
    requestId?: string;
  }): Promise<{
    result: PlateRecognitionResult | null;
    image: string | null;
  }> {
    const camera = await this.vehicleCheckinRepository.findCameraByType(
      params.cameraType,
    );
    if (!camera?.ipCamera) {
      this.logger.error(
        `[${params.context}] Chua cau hinh CameraConfig.ipCamera cho ${params.cameraType}`,
      );
      return { result: null, image: null };
    }

    const buffer = await this.cameraCaptureService.capturePhoto(
      camera.ipCamera,
    );
    if (!buffer) {
      return { result: null, image: null };
    }

    const capturedImage = this.bufferToDataUri(buffer);
    try {
      const result = await this.aiRecognitionService.recognizePlate({
        buffer,
        originalname: params.originalname,
      });
      return {
        result,
        image: result.annotated_image ?? capturedImage,
      };
    } catch (error) {
      this.logger.error(
        `[${params.context}] Goi AI that bai (${params.requestId ?? 'no-request-id'}): ${
          (error as Error).message
        }`,
      );
      return { result: null, image: capturedImage };
    }
  }

  private isAcceptedPlate(
    result: PlateRecognitionResult | null,
  ): result is PlateRecognitionResult & {
    plate_text: string;
    confidence: number;
  } {
    return usablePlate(result, this.getMinPlateConfidence());
  }

  private broadcastEntryEmergencyScanFailed(entryImage: string | null): void {
    this.gateMonitorGateway.broadcastEntryAttempt({
      cardUid: null,
      outcome: 'AI_LOW_CONFIDENCE',
      attemptCount: 1,
      detectedPlate: null,
      entryImage,
      requiresEmergency: true,
      cardOwner: null,
    });
  }

  private broadcastExitEmergencyScanFailed(exitImage: string | null): void {
    this.gateMonitorGateway.broadcastExitAttempt({
      cardUid: null,
      outcome: 'AI_LOW_CONFIDENCE',
      attemptCount: 1,
      detectedPlate: null,
      exitImage,
      requiresEmergency: true,
      cardOwner: null,
    });
  }
  // #endregion

  // #region Khớp biển số lúc ra
  private async matchPlateAndCheckout(
    card: RfidCard,
    cardOwner: GateMonitorCardOwner | null,
    session: ParkingSession,
    image: RecognizableImage,
    run: FlowRun,
    ipCamera: string,
  ): Promise<CheckoutMatchOutcome> {
    run.step('AI', 'running', 'Gửi ảnh sang AI nhận diện biển số');
    const result = await this.recognizeGatePlate(
      image,
      [session.entryPlate],
      run,
      ipCamera,
    );
    const minConfidence = this.getMinPlateConfidence();

    if (!usablePlate(result, minConfidence)) {
      const capturedImage =
        result.annotated_image ?? this.bufferToDataUri(image.buffer);
      const attemptCount =
        await this.rfidRecognitionAttemptRepository.registerFailure(
          card.cardUid,
          capturedImage,
          'exit',
        );
      run.fail(
        'AI',
        `AI không đọc được biển số đủ tin cậy (lần ${attemptCount}/3)`,
      );
      this.gateMonitorGateway.broadcastExitAttempt({
        cardUid: card.cardUid,
        outcome: 'AI_LOW_CONFIDENCE',
        attemptCount,
        detectedPlate: null,
        exitImage: capturedImage,
        requiresEmergency: attemptCount >= 3,
        cardOwner,
        candidatePlates: [session.entryPlate],
      });
      return { outcome: 'AI_LOW_CONFIDENCE', attemptCount };
    }
    run.trace(
      'AI',
      `Đọc được ${result.plate_text} · tin cậy ${(result.confidence * 100).toFixed(0)}%`,
      'success',
    );

    run.step('MATCH', 'running', 'Đối chiếu biển số lúc vào');
    if (!samePlate(session.entryPlate, result.plate_text)) {
      const capturedImage =
        result.annotated_image ?? this.bufferToDataUri(image.buffer);
      const attemptCount =
        await this.rfidRecognitionAttemptRepository.registerFailure(
          card.cardUid,
          capturedImage,
          'exit',
        );
      run.fail(
        'MATCH',
        `Biển ra ${result.plate_text} khác biển lúc vào ${session.entryPlate} (lần ${attemptCount}/3)`,
      );
      this.gateMonitorGateway.broadcastExitAttempt({
        cardUid: card.cardUid,
        outcome: 'PLATE_MISMATCH',
        attemptCount,
        detectedPlate: result.plate_text,
        exitImage: capturedImage,
        requiresEmergency: attemptCount >= 3,
        cardOwner,
        candidatePlates: [session.entryPlate],
      });
      return {
        outcome: 'PLATE_MISMATCH',
        attemptCount,
        detectedPlate: result.plate_text,
      };
    }
    run.trace('MATCH', 'Biển số khớp lúc vào', 'success');

    const outcome = await this.closeSession(session, {
      exitTime: new Date(),
      exitPlate: result.plate_text,
      exitImage: result.annotated_image,
      trace: run.trace,
    });
    const { saved, fee, paymentMethod, closeNow } = outcome;

    await this.rfidRecognitionAttemptRepository.clear(card.cardUid, 'exit');
    if (closeNow) {
      this.publishExitBarrierOpenCommand({
        sessionId: saved.id,
        plate: result.plate_text,
        cardUid: card.cardUid,
        source: 'EXIT_RFID_AI_MATCHED',
      });
      run.step('BARRIER', 'running', 'Đã gửi lệnh mở barrier - chờ xe qua hết');
    } else {
      run.step(
        'BARRIER',
        'running',
        'Chờ khách chuyển khoản SePay rồi mới mở barrier',
      );
    }
    this.gateMonitorGateway.broadcastExitAttempt({
      cardUid: card.cardUid,
      outcome: 'MATCHED',
      attemptCount: 0,
      detectedPlate: result.plate_text,
      exitImage: saved.exitImage ?? null,
      requiresEmergency: false,
      cardOwner,
      session: toExitSessionInfo(outcome),
    });

    this.logger.warn(
      `[EXIT RFID] Checkout xe ${result.plate_text} (session ${saved.id}), phi=${fee}, paymentMethod=${paymentMethod}`,
    );
    return { outcome: 'MATCHED', checkout: outcome };
  }
  // #endregion

  // #region Điều phối lượt ở cổng
  /** Mỗi lượt ở cổng = 1 run mới; web thấy runId đổi thì reset timeline của cột tương ứng. */
  private startGateRun(
    direction: GateDirection,
    cardUid: string | null,
  ): FlowRun {
    const runId = `${direction}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    return new FlowRun(runId, (event) =>
      this.gateMonitorGateway.broadcastFlowEvent({
        ...event,
        direction,
        cardUid,
      }),
    );
  }

  /** Báo firmware lượt quẹt bị từ chối để cổng về trạng thái rảnh ngay (không phải chờ timeout). */
  private publishGateDeny(
    direction: GateDirection,
    cardUid: string,
    reason: string,
  ): void {
    this.mqttService.publish(
      direction === 'entry'
        ? VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_BARRIER_COMMAND
        : VEHICLE_CHECKIN_MQTT_TOPICS.EXIT_BARRIER_COMMAND,
      {
        action: 'DENY',
        cardUid,
        reason,
        // Kiosk chỉ hiện "liên hệ bảo vệ" - không cho người đang lấy xe biết xe bị báo mất
        ...(reason === PhoneTapOutcome.VEHICLE_HELD
          ? { code: PhoneTapOutcome.SYSTEM_ERROR }
          : {}),
      },
    );
  }

  /**
   * Làn đang xử lý lượt khác (khoá làn ở GateEventListenerService): trả lượt quẹt thẻ/chạm điện
   * thoại này về cho firmware để cổng không đứng chờ - khách chạm lại sau khi xe trước qua.
   */
  rejectBusyGate(direction: GateDirection, cardUid: string): void {
    this.publishGateDeny(direction, cardUid, PhoneTapOutcome.GATE_BUSY);
  }

  /**
   * Điện thoại chạm đầu đọc nhưng mã lượt chạm không đổi ra được tài khoản (giả, đã dùng, hết
   * hạn): báo lên màn giám sát và trả cổng về rảnh.
   */
  rejectPhoneAtGate(
    direction: GateDirection,
    gateUid: string,
    reason: string,
    denyReason = 'PHONE_TOKEN_INVALID',
  ): void {
    const run = this.startGateRun(direction, gateUid);
    run.log(
      'info',
      `Điện thoại chạm đầu đọc cổng ${direction === 'entry' ? 'vào' : 'ra'}`,
    );
    run.step('CARD', 'running', 'Xác thực mã lượt chạm của điện thoại');
    run.fail('CARD', reason);
    this.publishGateDeny(direction, gateUid, denyReason);
  }
  // #endregion

  // #region Chạm điện thoại ở cổng
  /**
   * Lượt điện thoại chạm đầu đọc RFID (PhoneTapService đã đổi mã lượt chạm ra tài khoản, khoá
   * làn đang được giữ). Người được xác định bằng tài khoản chứ không bằng UID (điện thoại phát
   * UID ngẫu nhiên), sau đó đi đúng luồng của thẻ RFID qua thẻ ảo PHONE-<userId>: chụp camera,
   * AI, đối chiếu biển số, mở/đóng phiên, lệnh barrier, màn giám sát, sai 3 lần thì bảo vệ xác
   * nhận tay. gateUid: UID firmware đang chờ (HCE-...) - DENY phải mang đúng UID này.
   */
  async handlePhoneAtGate(
    direction: GateDirection,
    userId: number,
    gateUid: string,
  ): Promise<PhoneGateResult> {
    const credential = toPhoneCredential(userId);
    const run = this.startGateRun(direction, credential);
    run.log(
      'info',
      `Điện thoại chạm đầu đọc cổng ${direction === 'entry' ? 'vào' : 'ra'} (tài khoản #${userId})`,
    );
    run.step('CARD', 'running', 'Xác thực tài khoản của điện thoại');

    try {
      const card = await this.resolveCard(credential);
      if (!card) {
        run.fail('CARD', VehicleCheckinErrorMessage.PHONE_ACCOUNT_INVALID);
        this.publishGateDeny(
          direction,
          gateUid,
          PhoneTapOutcome.ACCOUNT_INVALID,
        );
        return toPhoneGateResult({
          outcome: PhoneTapOutcome.ACCOUNT_INVALID,
        });
      }
      const cardOwner = await this.getCardOwnerInfo(userId);
      run.trace('CARD', describeCardOwner(card, cardOwner), 'success');

      const result =
        direction === 'entry'
          ? await this.runEntryForCard(run, card, cardOwner)
          : await this.runExitForCard(run, card, cardOwner);
      if (result.outcome !== 'MATCHED') {
        this.logger.warn(
          `Tu choi luot dien thoai ${credential} o cong ${direction}: ${result.outcome}`,
        );
        this.publishGateDeny(direction, gateUid, result.outcome);
      }
      return toPhoneGateResult(result);
    } catch (error) {
      run.fail(run.currentStep, `Lỗi hệ thống: ${(error as Error).message}`);
      this.publishGateDeny(direction, gateUid, 'SYSTEM_ERROR');
      this.logger.error(
        `Loi xu ly luot dien thoai ${credential} o cong ${direction}: ${(error as Error).message}`,
      );
      return toPhoneGateResult({ outcome: PhoneTapOutcome.SYSTEM_ERROR });
    }
  }
  // #endregion

  // #region Tìm thẻ, chặn phiên trùng
  /**
   * Thẻ RFID đang hoạt động, hoặc thẻ ảo PHONE-<userId> của ứng dụng - thẻ ảo không có bản ghi
   * rfid_cards nên dựng tạm từ tài khoản (còn hoạt động, chưa xoá).
   */
  private async resolveCard(cardUid: string): Promise<RfidCard | null> {
    const phoneUserId = parsePhoneCredential(cardUid);
    if (phoneUserId === null) {
      return this.vehicleCheckinRepository.findActiveCardByUid(cardUid);
    }
    const user = await this.userRepository.findById(phoneUserId);
    if (!user || user.isDelete || user.status !== UserStatus.ACTIVE) {
      return null;
    }
    return Object.assign(new RfidCard(), {
      id: cardUid,
      cardUid,
      userId: user.id,
      isActive: true,
    });
  }

  /**
   * Lượt quẹt từ đầu đọc (MQTT) luôn là thẻ thật - chuỗi PHONE-... gửi qua MQTT là giả mạo
   * (thẻ ảo chỉ sinh ra sau khi đã xác thực tài khoản bằng token ở API chạm điện thoại).
   */
  private findPhysicalCard(cardUid: string): Promise<RfidCard | null> {
    if (parsePhoneCredential(cardUid) !== null) {
      return Promise.resolve(null);
    }
    return this.vehicleCheckinRepository.findActiveCardByUid(cardUid);
  }

  /**
   * 1 thẻ = 1 phiên, 1 tài khoản = 1 xe trong bãi. Kiểm tra theo THẺ trước: thẻ đổi chủ thì phiên
   * cũ của chủ trước vẫn gắn thẻ này, chỉ kiểm tra tài khoản sẽ lọt và lượt ra lấy nhầm phiên.
   */
  private async findBlockingSession(
    cardUid: string,
    userId: number,
  ): Promise<BlockingSession | null> {
    const byCard =
      await this.vehicleCheckinRepository.findOpenSessionByCardUid(cardUid);
    if (byCard) {
      return { session: byCard, blockedBy: 'CARD' };
    }
    const byAccount =
      await this.vehicleCheckinRepository.findCurrentSessionByUserId(userId);
    return byAccount ? { session: byAccount, blockedBy: 'ACCOUNT' } : null;
  }

  private async assertNoActiveSession(
    cardUid: string,
    userId: number,
  ): Promise<void> {
    const blocking = await this.findBlockingSession(cardUid, userId);
    if (blocking) {
      throw new ConflictException(describeBlockingSession(blocking));
    }
  }
  // #endregion

  // #region Cấu hình cổng
  /** Danh sách gate (cổng vật lý) kèm cặp camera vào/ra - dùng cho màn hình gộp checkin/checkout. */
  async listGates(): Promise<GateResponseDto[]> {
    const gates = await this.vehicleCheckinRepository.findAllGatesWithCameras();
    return gates.map(toGateResponseDto);
  }

  /** Gọi bởi PaymentService (qua forwardRef) khi xét điều kiện hoàn tiền gói - "gói đã được
   * dùng để checkout miễn phí lần nào trong khoảng thời gian gói đó còn hiệu lực chưa". */
  hasUsedActivePackageBetween(
    userId: number,
    start: Date,
    end: Date,
    manager?: EntityManager,
  ): Promise<boolean> {
    return this.vehicleCheckinRepository.existsActivePackageCheckoutBetween(
      userId,
      start,
      end,
      manager,
    );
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

  /** Ngưỡng tin cậy AI - public để trang test luồng dùng đúng ngưỡng của cổng thật. */
  getMinPlateConfidence(): number {
    return (
      this.configService.get<number>('AI_MIN_PLATE_CONFIDENCE') ??
      MIN_PLATE_CONFIDENCE
    );
  }
  // #endregion

  // #region Thông báo phiên gửi xe
  /**
   * Báo "xe đã vào bãi" cho chủ xe (push + in-app + WebSocket qua NotificationService).
   * Không await: barrier/WebSocket cổng không phải chờ FCM, và NotificationService.send tự nuốt
   * lỗi nên không có promise rejection trôi nổi. Khách vãng lai (userId=null) thì bỏ qua.
   */
  private notifySessionStarted(session: ParkingSession): void {
    if (!session.userId) {
      return;
    }
    void this.notificationService.send({
      userId: session.userId,
      type: NotificationType.CHECKIN_SUCCESS,
      // Chủ xe vừa tự quẹt ở cổng, màn và loa cổng đã báo - chỉ làm mới app nếu đang mở
      delivery: NotificationDelivery.LIVE,
      title: 'Xe đã vào bãi',
      body: `Xe ${session.entryPlate} đã gửi lúc ${formatClock(session.entryTime)}.`,
      data: this.sessionNotificationData(session),
    });
  }

  /** Báo "xe đã rời bãi" kèm cách tính phí. Phiên còn AWAITING_PAYMENT chưa phải lấy xe xong. */
  private notifySessionEnded(session: ParkingSession): void {
    if (!session.userId || session.status !== CheckinStatus.CHECKED_OUT) {
      return;
    }
    const plate = session.exitPlate ?? session.entryPlate;
    void this.notificationService.send({
      userId: session.userId,
      type: NotificationType.CHECKOUT_SUCCESS,
      delivery: checkoutDelivery(session),
      title: 'Xe đã rời bãi',
      body: `Xe ${plate} đã lấy lúc ${formatClock(session.exitTime ?? new Date())}. ${describeCheckoutFee(session)}`,
      data: this.sessionNotificationData(session),
    });
  }

  // FCM data chỉ nhận string - client dựa vào sessionId/status để tải lại thẻ "xe hiện tại"
  private sessionNotificationData(
    session: ParkingSession,
  ): Record<string, string> {
    return {
      sessionId: String(session.id),
      status: session.status,
      plate: session.exitPlate ?? session.entryPlate,
      ...(session.checkoutPaymentMethod
        ? { paymentMethod: session.checkoutPaymentMethod }
        : {}),
    };
  }
  // #endregion

  // #region Hàm phụ
  private calculateDurationMinutes(entryTime: Date, exitTime: Date): number {
    const diffMs = exitTime.getTime() - entryTime.getTime();
    return Math.max(0, Math.round(diffMs / 60_000));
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
  // #endregion

  // #region Khớp biển số lúc vào
  private async matchPlateAndCheckin(
    card: RfidCard,
    vehicles: Vehicle[],
    image: RecognizableImage,
    run?: FlowRun,
    ipCamera?: string,
  ): Promise<MatchOutcome> {
    run?.step('AI', 'running', 'Gửi ảnh sang AI nhận diện biển số');
    const result = await this.recognizeGatePlate(
      image,
      vehicles.map((vehicle) => vehicle.plate),
      run,
      ipCamera,
    );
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

    if (!usablePlate(result, minConfidence)) {
      const capturedImage =
        result.annotated_image ?? this.bufferToDataUri(image.buffer);
      const attemptCount =
        await this.rfidRecognitionAttemptRepository.registerFailure(
          card.cardUid,
          capturedImage,
        );
      this.logger.log(
        `[ENTRY BROADCAST] outcome=AI_LOW_CONFIDENCE cardUid=${card.cardUid} hasImage=${capturedImage.length > 0} imageLength=${capturedImage.length}`,
      );
      run?.fail(
        'AI',
        `AI không đọc được biển số đủ tin cậy (lần ${attemptCount}/3)`,
      );
      this.gateMonitorGateway.broadcastEntryAttempt({
        cardUid: card.cardUid,
        outcome: 'AI_LOW_CONFIDENCE',
        attemptCount,
        detectedPlate: null,
        entryImage: capturedImage,
        requiresEmergency: attemptCount >= 3,
        cardOwner,
        candidatePlates: vehicles.map((vehicle) => vehicle.plate),
      });
      return { outcome: 'AI_LOW_CONFIDENCE', attemptCount };
    }

    run?.trace(
      'AI',
      `Đọc được ${result.plate_text} · tin cậy ${(result.confidence * 100).toFixed(0)}%`,
      'success',
    );

    run?.step('MATCH', 'running', 'Đối chiếu với xe đã đăng ký');
    const matchedVehicle = vehicles.find((vehicle) =>
      samePlate(vehicle.plate, result.plate_text),
    );
    if (!matchedVehicle) {
      const capturedImage =
        result.annotated_image ?? this.bufferToDataUri(image.buffer);
      const attemptCount =
        await this.rfidRecognitionAttemptRepository.registerFailure(
          card.cardUid,
          capturedImage,
        );
      this.logger.log(
        `[ENTRY BROADCAST] outcome=PLATE_MISMATCH cardUid=${card.cardUid} detectedPlate=${result.plate_text} hasImage=${capturedImage.length > 0} imageLength=${capturedImage.length}`,
      );
      run?.fail(
        'MATCH',
        `Biển ${result.plate_text} không thuộc chủ thẻ (lần ${attemptCount}/3)`,
      );
      this.gateMonitorGateway.broadcastEntryAttempt({
        cardUid: card.cardUid,
        outcome: 'PLATE_MISMATCH',
        attemptCount,
        detectedPlate: result.plate_text,
        entryImage: capturedImage,
        requiresEmergency: attemptCount >= 3,
        cardOwner,
        candidatePlates: vehicles.map((vehicle) => vehicle.plate),
      });
      return {
        outcome: 'PLATE_MISMATCH',
        attemptCount,
        detectedPlate: result.plate_text,
      };
    }
    run?.trace('MATCH', `Khớp xe ${matchedVehicle.plate}`, 'success');

    const saved = await this.openSession({
      vehicleId: matchedVehicle.id,
      userId: card.userId,
      plate: result.plate_text,
      entryImage: result.annotated_image,
      cardUid: card.cardUid,
      trace: run?.trace,
    });

    this.mqttService.publish(
      VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_BARRIER_COMMAND,
      {
        action: 'OPEN',
        sessionId: saved.id,
        cardUid: card.cardUid,
        plate: result.plate_text,
      },
    );
    run?.step('BARRIER', 'running', 'Đã gửi lệnh mở barrier - chờ xe qua hết');

    await this.rfidRecognitionAttemptRepository.clear(card.cardUid);
    const savedEntryImage = saved.entryImage ?? null;
    this.logger.log(
      `[ENTRY BROADCAST] outcome=MATCHED cardUid=${card.cardUid} detectedPlate=${result.plate_text} hasImage=${!!savedEntryImage} imageLength=${savedEntryImage?.length ?? 0}`,
    );
    this.gateMonitorGateway.broadcastEntryAttempt({
      cardUid: card.cardUid,
      outcome: 'MATCHED',
      attemptCount: 0,
      detectedPlate: result.plate_text,
      entryImage: savedEntryImage,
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
  // #endregion

  // #region Tra chủ xe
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
  // #endregion

  // #region Danh sách phiên (web, app)
  async getActiveSessions(): Promise<any[]> {
    const sessions = await this.vehicleCheckinRepository.findActiveSessions();
    return sessions.map((s) => ({
      id: s.id,
      plate: s.entryPlate,
      type: s.userId ? 'student' : 'guest', // Demo mapping
      entryTime: s.entryTime,
      status: s.status,
    }));
  }

  async getSessionHistory(): Promise<any[]> {
    const sessions = await this.vehicleCheckinRepository.findSessionHistory();
    return sessions.map((s) => ({
      id: s.id,
      plate: s.entryPlate,
      type: s.userId ? 'student' : 'guest',
      entryTime: s.entryTime,
      exitTime: s.exitTime,
      status: s.status,
    }));
  }

  async getActiveGuests(): Promise<any[]> {
    const sessions =
      await this.vehicleCheckinRepository.findActiveGuestSessions();
    return sessions.map((s) => ({
      id: s.id,
      plate: s.entryPlate,
      entryTime: s.entryTime,
      status: s.status,
    }));
  }

  async getMyCurrentSession(
    userId: number,
  ): Promise<ParkingSessionResponseDto | null> {
    const session =
      await this.vehicleCheckinRepository.findCurrentSessionByUserId(userId);
    if (!session) {
      return null;
    }
    // Tạm tính theo đúng luật checkout (resolveCheckoutFee): gói miễn phí lượt, phạt qua đêm vẫn thu
    const [coveredByPackage, charge, benefits] = await Promise.all([
      this.paymentService.hasActivePackage(userId),
      this.pricingService.calculateCharge(session.entryTime, new Date()),
      this.reputationService.getBenefits(userId),
    ]);
    const reputationDiscount = coveredByPackage
      ? 0
      : Math.round((charge.baseFee * benefits.feeDiscountPercent) / 100);
    const estimatedFee =
      (coveredByPackage ? 0 : charge.baseFee - reputationDiscount) +
      charge.overnightPenalty;
    return {
      ...toParkingSessionResponseDto(session),
      estimatedFee,
      coveredByPackage,
      reputationDiscount,
    };
  }

  async getMySessionHistory(
    userId: number,
    page: number = 1,
    limit: number = 10,
  ): Promise<{
    items: ParkingSessionResponseDto[];
    total: number;
    page: number;
    limit: number;
  }> {
    const result =
      await this.vehicleCheckinRepository.findSessionHistoryByUserId(
        userId,
        page,
        limit,
      );
    return {
      items: result.data.map(toParkingSessionResponseDto),
      total: result.total,
      page,
      limit,
    };
  }
  // #endregion
}

// #region Kiểu dữ liệu, hàm phụ ngoài class
/** Lưu phiên đã đóng - chạy bên trong transaction của khoản phí. */
type CheckoutCommit = (
  manager: EntityManager,
  result: CheckoutFeeResult,
) => Promise<void>;

interface CheckoutFeeResult {
  fee: number;
  charge: ParkingCharge;
  coveredByPackage: boolean;
  reputationDiscount?: number;
  paymentMethod: CheckoutPaymentMethod;
  referenceCode?: string;
  qrCode?: string;
  /** Chuỗi VietQR (EMV) gốc của qrCode - màn TFT ở cổng ra tự vẽ mã từ chuỗi này. */
  qrPayload?: string;
  transactionId?: number;
  closeNow: boolean;
}

export interface ReputationPenalty {
  points: number;
  pointsBefore: number;
  pointsAfter: number;
}

export interface CheckoutOutcome extends CheckoutFeeResult {
  saved: ParkingSession;
  reputationPenalty: ReputationPenalty | null;
}

/** Gói kết quả đóng phiên thành payload 'gate:exit-attempt' - màn giám sát hiện đủ phí/gói/uy tín. */
function toExitSessionInfo(
  outcome: CheckoutOutcome,
): GateExitAttemptSessionInfo {
  const { saved } = outcome;
  return {
    id: saved.id,
    entryTime: saved.entryTime.toISOString(),
    exitPlate: saved.exitPlate!,
    exitTime: saved.exitTime!.toISOString(),
    feeToBePaid: saved.feeToBePaid,
    paymentMethod: outcome.paymentMethod,
    paymentTransactionId: saved.paymentTransactionId ?? undefined,
    durationMinutes: saved.durationMinutes ?? undefined,
    qrCode: outcome.qrCode,
    referenceCode: outcome.referenceCode,
    coveredByPackage: outcome.coveredByPackage,
    charge: outcome.charge,
    reputationDiscount: outcome.reputationDiscount ?? 0,
    reputationPenalty: outcome.reputationPenalty,
  };
}

function describeBlockingSession({
  session,
  blockedBy,
}: BlockingSession): string {
  const base =
    blockedBy === 'CARD'
      ? VehicleCheckinErrorMessage.CARD_ALREADY_PARKED
      : VehicleCheckinErrorMessage.ACCOUNT_ALREADY_PARKED;
  return `${base} (xe ${session.entryPlate}, phiên #${session.id})`;
}

function describeCardOwner(
  card: RfidCard,
  owner: GateMonitorCardOwner | null,
): string {
  const kind =
    parsePhoneCredential(card.cardUid) !== null ? 'Điện thoại' : 'Thẻ';
  return owner
    ? `${kind} của ${owner.fullName ?? owner.email}`
    : `${kind} của tài khoản #${card.userId}`;
}

const PHONE_TAP_OUTCOMES = new Set<string>(Object.values(PhoneTapOutcome));

function toPhoneGateResult(result: GateRunResult): PhoneGateResult {
  return {
    // Mã lạ (không thuộc luồng điện thoại) coi như lỗi hệ thống thay vì để lọt ra app
    outcome: PHONE_TAP_OUTCOMES.has(result.outcome)
      ? (result.outcome as PhoneTapOutcome)
      : PhoneTapOutcome.SYSTEM_ERROR,
    attemptCount: result.attemptCount ?? 0,
    detectedPlate: result.detectedPlate ?? null,
    session: result.session ?? null,
    checkout: result.checkout ?? null,
  };
}

function formatDateTime(date: Date): string {
  return new Date(date).toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  });
}

/**
 * Chỉ đẩy push khi chủ xe cần làm gì đó (nợ phí, bị phạt qua đêm); trừ ví bình thường thì lưu
 * hộp thư để đối chiếu, có gói thì không cần lưu gì.
 */
function checkoutDelivery(session: ParkingSession): NotificationDelivery {
  if (
    session.checkoutPaymentMethod === CheckoutPaymentMethod.WALLET_DEBT ||
    Number(session.overnightPenalty ?? 0) > 0
  ) {
    return NotificationDelivery.PUSH;
  }
  if (session.checkoutPaymentMethod === CheckoutPaymentMethod.ACTIVE_PACKAGE) {
    return NotificationDelivery.LIVE;
  }
  return NotificationDelivery.INBOX;
}

function describeAuditLog(log: {
  chainSeq: string;
  operatorName: string | null;
  reason: string | null;
}): string {
  const reason = log.reason
    ? (GATE_OVERRIDE_REASON_LABELS[
        log.reason as keyof typeof GATE_OVERRIDE_REASON_LABELS
      ] ?? log.reason)
    : 'không rõ';
  return `Đã ghi nhật ký can thiệp #${log.chainSeq}: ${log.operatorName ?? 'không rõ người bấm'}, lý do: ${reason}`;
}

// Giờ Việt Nam cố định - server có thể chạy ở múi giờ UTC
function formatClock(date: Date): string {
  return new Date(date).toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  });
}

function formatVnd(amount: number | string | null | undefined): string {
  return `${Number(amount ?? 0).toLocaleString('vi-VN')}đ`;
}

function describeCheckoutFee(session: ParkingSession): string {
  switch (session.checkoutPaymentMethod) {
    case CheckoutPaymentMethod.ACTIVE_PACKAGE:
      return 'Miễn phí nhờ gói tháng.';
    case CheckoutPaymentMethod.WALLET_DEDUCTED:
      return `Đã trừ ${formatVnd(session.feeToBePaid)} từ ví.`;
    case CheckoutPaymentMethod.WALLET_DEBT:
      return `Ví không đủ, đã ghi nợ ${formatVnd(session.feeToBePaid)} - thanh toán trong mục Lịch sử.`;
    case CheckoutPaymentMethod.SEPAY_PENDING:
      return `Đã thanh toán ${formatVnd(session.feeToBePaid)} qua chuyển khoản.`;
    default:
      return session.feeToBePaid
        ? `Phí gửi xe: ${formatVnd(session.feeToBePaid)}.`
        : '';
  }
}
// #endregion
