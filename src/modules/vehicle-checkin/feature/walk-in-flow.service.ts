import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { MqttService } from '../../../mqtt/mqtt.service';
import { CameraConfig } from '../data-access/camera-config.entity';
import { Vehicle } from '../data-access/vehicle.entity';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import type {
  WalkInCameraDto,
  WalkInConfigResponseDto,
  WalkInDetectionDto,
  WalkInDirection,
  WalkInResultPayload,
  WalkInTrigger,
} from '../dto/walk-in.dto';
import { FlowRun } from '../util/flow-run';
import { normalizePlate } from '../util/plate-normalizer.util';
import {
  CameraType,
  CheckinStatus,
  VEHICLE_CHECKIN_MQTT_TOPICS,
  VehicleCheckinErrorMessage,
  WalkInDenyCode,
} from '../util/vehicle-checkin.constants';
import { AiRecognitionService } from './ai-recognition.service';
import { CameraCaptureService } from './camera-capture.service';
import { GateMonitorGateway } from './gate-monitor.gateway';
import { VehicleCheckinService } from './vehicle-checkin.service';

// Retained trên broker công khai có thể rơi - phát lại định kỳ để devkit luôn đúng trạng thái
const DETECTION_REPUBLISH_MS = 60_000;
const PLATE_MAX_ATTEMPTS = 3;
const PLATE_RETRY_DELAY_MS = 1000;
// Lượt ra: mặt rõ nhưng không khớp liên tiếp chừng này lần thì dừng, gọi bảo vệ
const FACE_MAX_MISMATCHES = 5;

interface WalkInRun {
  id: string;
  direction: WalkInDirection;
  trigger: WalkInTrigger;
  flow: FlowRun;
  cancelled: boolean;
  done: Promise<void>;
}

interface CapturedFace {
  evidenceImage: string;
  faceImage: string | null;
  embedding: number[];
  matchScore?: number;
  matchThreshold?: number;
}

interface CapturedPlate {
  plate: string;
  image: string | null;
}

/** Luồng dừng giữa chừng có chủ đích (không khớp, huỷ...) - khác lỗi hệ thống. */
class WalkInStopped extends Error {
  constructor(
    message: string,
    readonly code: WalkInDenyCode,
    readonly outcome: 'FAILED' | 'CANCELLED' = 'FAILED',
    readonly extra: Partial<WalkInResultPayload> = {},
  ) {
    super(message);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toDataUri(buffer: Buffer): string {
  return `data:image/jpeg;base64,${buffer.toString('base64')}`;
}

/**
 * Khách vãng lai (không thẻ, không tài khoản) - khuôn mặt làm "vé":
 *  - Vào: chụp liên tục tới khi được 1 khuôn mặt rõ -> đọc biển số -> biển chưa có phiên ->
 *    mở phiên lưu ảnh mặt + biển + vector khuôn mặt -> mở barrier.
 *  - Ra: đọc biển -> tìm phiên khách vãng lai theo biển -> chụp liên tục tới khi mặt khớp vector
 *    lúc vào -> tính phí -> QR SePay -> webhook xác nhận thì confirmSepayPayment mở barrier.
 * Mỗi cổng chỉ chạy 1 lượt tại 1 thời điểm. Tiến trình phát qua /ws/gate-monitor (walkin:*).
 */
@Injectable()
export class WalkInFlowService implements OnApplicationBootstrap {
  private readonly logger = new Logger(WalkInFlowService.name);
  private readonly runs = new Map<WalkInDirection, WalkInRun>();
  // Mặc định TẮT - chỉ bật từ trang web test; khởi động lại server thì về tắt
  private detectionEnabled = false;

  constructor(
    private readonly repository: VehicleCheckinRepository,
    private readonly aiRecognitionService: AiRecognitionService,
    private readonly cameraCaptureService: CameraCaptureService,
    private readonly vehicleCheckinService: VehicleCheckinService,
    private readonly gateMonitorGateway: GateMonitorGateway,
    private readonly mqttService: MqttService,
    private readonly configService: ConfigService,
  ) {}

  onApplicationBootstrap(): void {
    this.publishDetectionConfig();
  }

  @Interval('walkin-detection-republish', DETECTION_REPUBLISH_MS)
  republishDetectionConfig(): void {
    this.publishDetectionConfig();
  }

  // ============================================================
  // Cấu hình / camera / công tắc siêu âm
  // ============================================================

  getDetection(): WalkInDetectionDto {
    return {
      enabled: this.detectionEnabled,
      thresholdCm:
        this.configService.get<number>('WALKIN_DETECT_DISTANCE_CM') ?? 12,
      dwellMs: this.configService.get<number>('WALKIN_DETECT_DWELL_MS') ?? 3000,
    };
  }

  setDetection(enabled: boolean): WalkInDetectionDto {
    this.detectionEnabled = enabled;
    this.publishDetectionConfig();
    this.logger.warn(
      `Nhan dien sieu am khach vang lai: ${enabled ? 'BAT' : 'TAT'}`,
    );
    return this.getDetection();
  }

  async getConfig(): Promise<WalkInConfigResponseDto> {
    const [face, entryPlate, exitPlate] = await Promise.all([
      this.repository.findCameraByType(CameraType.FACE),
      this.repository.findCameraByType(CameraType.ENTRY_GATE),
      this.repository.findCameraByType(CameraType.EXIT_GATE),
    ]);
    return {
      faceCamera: toCameraDto(face),
      entryPlateCamera: toCameraDto(entryPlate),
      exitPlateCamera: toCameraDto(exitPlate),
      detection: this.getDetection(),
      activeDirections: [...this.runs.keys()],
    };
  }

  private publishDetectionConfig(): void {
    const detection = this.getDetection();
    this.mqttService.publish(
      VEHICLE_CHECKIN_MQTT_TOPICS.WALKIN_DETECTION_CONFIG,
      detection,
      { retain: true },
    );
    this.gateMonitorGateway.broadcastWalkInDetection(detection);
  }

  // ============================================================
  // Bắt đầu / huỷ lượt
  // ============================================================

  /** Chạy nền - tiến trình + kết quả đi qua WebSocket, response chỉ trả runId để web lọc sự kiện. */
  start(direction: WalkInDirection, trigger: WalkInTrigger): { runId: string } {
    if (this.runs.has(direction)) {
      throw new ConflictException(
        VehicleCheckinErrorMessage.WALKIN_RUN_IN_PROGRESS,
      );
    }
    const id = `walkin-${direction}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const flow = new FlowRun(id, (event) =>
      this.gateMonitorGateway.broadcastWalkInFlowEvent({ ...event, direction }),
    );
    const run: WalkInRun = {
      id,
      direction,
      trigger,
      flow,
      cancelled: false,
      done: Promise.resolve(),
    };
    this.runs.set(direction, run);
    run.done = this.execute(run).finally(() => {
      if (this.runs.get(direction) === run) {
        this.runs.delete(direction);
      }
    });
    return { runId: id };
  }

  cancel(direction: WalkInDirection): void {
    const run = this.runs.get(direction);
    if (!run) {
      throw new NotFoundException(VehicleCheckinErrorMessage.WALKIN_NO_RUN);
    }
    run.cancelled = true;
  }

  /**
   * Có thẻ RFID quẹt ở cổng đang chạy lượt khách vãng lai (xe thành viên đứng quá lâu trước cảm
   * biến) - nhường cho luồng thẻ, không được mở phiên vãng lai cho xe có thẻ.
   */
  cancelIfActive(direction: WalkInDirection): void {
    const run = this.runs.get(direction);
    if (run && !run.cancelled) {
      run.cancelled = true;
      this.logger.warn(
        `[WALK-IN] Huy luot ${run.id}: co the quet o cong ${direction}`,
      );
    }
  }

  /** Chờ lượt hiện tại của cổng chạy xong - dùng cho test và khi cần xử lý tuần tự. */
  async whenIdle(direction: WalkInDirection): Promise<void> {
    await this.runs.get(direction)?.done;
  }

  /** MQTT vehicle-detected từ devkit: chỉ chạy khi công tắc đang bật và cổng đang rảnh. */
  handleVehicleDetected(direction: WalkInDirection): void {
    if (!this.detectionEnabled) {
      this.logger.log(
        `[WALK-IN] Bo qua vehicle-detected cong ${direction}: nhan dien sieu am dang tat`,
      );
      return;
    }
    if (this.runs.has(direction)) {
      return; // xe đang làm thủ tục vẫn đứng dưới cảm biến - không mở lượt mới
    }
    this.start(direction, 'SENSOR');
  }

  // ============================================================
  // Thực thi
  // ============================================================

  private async execute(run: WalkInRun): Promise<void> {
    const label = run.direction === 'entry' ? 'check-in' : 'check-out';
    run.flow.log(
      'info',
      `Bắt đầu ${label} khách vãng lai (${run.trigger === 'WEB' ? 'nút trên web' : 'cảm biến siêu âm'})`,
    );
    try {
      const result =
        run.direction === 'entry'
          ? await this.runCheckin(run)
          : await this.runCheckout(run);
      this.emitResult(run, result);
    } catch (error) {
      const stopped = error instanceof WalkInStopped ? error : null;
      const message = stopped
        ? stopped.message
        : `Lỗi hệ thống: ${(error as Error).message}`;
      if (!stopped) {
        this.logger.error(
          `[WALK-IN] ${run.id}: ${(error as Error).stack ?? message}`,
        );
      }
      run.flow.fail(run.flow.currentStep, message);
      this.denyGate(
        run.direction,
        message,
        stopped?.code ?? WalkInDenyCode.SYSTEM_ERROR,
      );
      this.emitResult(run, {
        outcome: stopped?.outcome ?? 'FAILED',
        message,
        ...(stopped?.extra ?? {}),
      });
    }
  }

  private async runCheckin(
    run: WalkInRun,
  ): Promise<Omit<WalkInResultPayload, 'runId' | 'direction'>> {
    const faceCamera = await this.requireCamera(run, 'FACE', CameraType.FACE);
    const face = await this.captureFace(run, faceCamera, null);

    const plateCamera = await this.requireCamera(
      run,
      'AI',
      CameraType.ENTRY_GATE,
    );
    const plate = await this.capturePlate(run, plateCamera, 'entry-plate.jpg');
    const extra = {
      plate: plate.plate,
      plateImage: plate.image,
      faceImage: face.evidenceImage,
    };

    run.flow.step(
      'SESSION',
      'running',
      'Kiểm tra biển số đã có phiên trong bãi chưa',
    );
    const open = await this.repository.findActiveSessionByNormalizedPlate(
      normalizePlate(plate.plate),
    );
    if (open) {
      throw new WalkInStopped(
        `Biển ${plate.plate} đang có phiên #${open.id} trong bãi - phải check-out xe đó trước`,
        WalkInDenyCode.PLATE_ALREADY_PARKED,
        'FAILED',
        extra,
      );
    }
    run.flow.trace('SESSION', 'Biển số chưa có phiên nào trong bãi', 'success');

    this.throwIfCancelled(run);
    const vehicle = await this.findOrCreateVehicle(plate.plate);
    const saved = await this.vehicleCheckinService.openSession({
      vehicleId: vehicle.id,
      userId: null,
      plate: plate.plate,
      entryImage: plate.image,
      cardUid: null,
      entryFaceImage: face.evidenceImage,
      faceEmbedding: face.embedding,
      trace: run.flow.trace,
    });

    this.mqttService.publish(
      VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_BARRIER_COMMAND,
      {
        action: 'OPEN',
        sessionId: saved.id,
        plate: plate.plate,
        source: 'WALK_IN',
      },
    );
    run.flow.step(
      'BARRIER',
      'running',
      'Đã gửi lệnh mở barrier - chờ xe qua hết',
    );

    return {
      outcome: 'SUCCESS',
      message: `Đã mở phiên #${saved.id} cho xe ${plate.plate}`,
      ...extra,
      session: { id: saved.id, entryTime: saved.entryTime.toISOString() },
    };
  }

  private async runCheckout(
    run: WalkInRun,
  ): Promise<Omit<WalkInResultPayload, 'runId' | 'direction'>> {
    const plateCamera = await this.requireCamera(
      run,
      'AI',
      CameraType.EXIT_GATE,
    );
    const plate = await this.capturePlate(run, plateCamera, 'exit-plate.jpg');

    run.flow.step(
      'SESSION',
      'running',
      'Tìm phiên khách vãng lai theo biển số',
    );
    const session = await this.repository.findOpenWalkInSessionByPlate(
      normalizePlate(plate.plate),
    );
    if (!session?.faceEmbedding) {
      throw new WalkInStopped(
        `Không có phiên khách vãng lai nào đang gửi với biển ${plate.plate} - xe có thẻ thì quẹt thẻ ở cổng ra`,
        WalkInDenyCode.WALKIN_SESSION_NOT_FOUND,
        'FAILED',
        { plate: plate.plate, plateImage: plate.image },
      );
    }
    run.flow.trace(
      'SESSION',
      `Phiên #${session.id} - vào lúc ${session.entryTime.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`,
      'success',
    );

    const faceCamera = await this.requireCamera(run, 'FACE', CameraType.FACE);
    const extra = {
      plate: plate.plate,
      plateImage: plate.image,
      entryFaceImage: session.entryFaceImage ?? null,
    };
    let face: CapturedFace;
    try {
      face = await this.captureFace(run, faceCamera, session.faceEmbedding);
    } catch (error) {
      if (error instanceof WalkInStopped) {
        throw new WalkInStopped(error.message, error.code, error.outcome, {
          ...extra,
          ...error.extra,
        });
      }
      throw error;
    }

    this.throwIfCancelled(run);
    // Ghi minh chứng lúc ra cùng lần lưu đóng phiên
    session.exitFaceImage = face.evidenceImage;
    session.faceMatchScore = face.matchScore ?? null;
    const outcome = await this.vehicleCheckinService.closeSession(session, {
      exitTime: new Date(),
      exitPlate: plate.plate,
      exitImage: plate.image,
      trace: run.flow.trace,
    });
    const { saved } = outcome;

    const resultSession = {
      id: saved.id,
      entryTime: saved.entryTime.toISOString(),
      exitTime: saved.exitTime?.toISOString() ?? null,
      durationMinutes: saved.durationMinutes ?? null,
      feeToBePaid: saved.feeToBePaid,
      paymentMethod: outcome.paymentMethod,
      qrCode: outcome.qrCode,
      referenceCode: outcome.referenceCode,
      charge: outcome.charge,
    };
    const common = {
      ...extra,
      faceImage: face.evidenceImage,
      faceMatchScore: face.matchScore ?? null,
      faceMatchThreshold: face.matchThreshold ?? null,
      session: resultSession,
    };

    if (outcome.closeNow) {
      // Phí 0 (không xảy ra với bảng giá hiện tại) - không cần chờ thanh toán
      this.mqttService.publish(
        VEHICLE_CHECKIN_MQTT_TOPICS.EXIT_BARRIER_COMMAND,
        {
          action: 'OPEN',
          sessionId: saved.id,
          plate: plate.plate,
          source: 'WALK_IN',
        },
      );
      run.flow.step(
        'BARRIER',
        'running',
        'Đã gửi lệnh mở barrier - chờ xe qua hết',
      );
      return {
        outcome: 'SUCCESS',
        message: `Đã đóng phiên #${saved.id}`,
        ...common,
      };
    }

    run.flow.step(
      'PAYMENT',
      'running',
      `Chờ khách quét QR chuyển khoản ${Number(saved.feeToBePaid).toLocaleString('vi-VN')}đ`,
    );
    run.flow.step('BARRIER', 'running', 'Nhận đủ tiền thì barrier tự mở');
    return {
      outcome: 'AWAITING_PAYMENT',
      message: `Khuôn mặt khớp - chờ thanh toán phiên #${saved.id}`,
      ...common,
    };
  }

  /**
   * Chụp liên tục tới khi được 1 khuôn mặt đạt chất lượng (lượt vào) hoặc khớp vector lúc vào
   * (lượt ra). Lý do chưa đạt hiện thẳng lên bước FACE để khách/bảo vệ chỉnh tư thế.
   */
  private async captureFace(
    run: WalkInRun,
    camera: CameraConfig,
    expectedEmbedding: number[] | null,
  ): Promise<CapturedFace> {
    const timeoutMs =
      this.configService.get<number>('WALKIN_FACE_TIMEOUT_MS') ?? 30000;
    const intervalMs =
      this.configService.get<number>('WALKIN_FACE_INTERVAL_MS') ?? 700;
    const deadline = Date.now() + timeoutMs;
    const verb = expectedEmbedding ? 'Xác minh' : 'Chụp';
    // 1 khung hình vượt ngưỡng chưa đủ: lượt ra chụp liên tục nên người lạ có nhiều lần thử để
    // "trúng" - bắt buộc khớp N khung LIÊN TIẾP, lệch 1 khung là đếm lại
    const requiredMatches =
      this.configService.get<number>('WALKIN_FACE_MATCH_CONSECUTIVE') ?? 2;
    let attempt = 0;
    let mismatches = 0;
    let consecutiveMatches = 0;
    let lowestMatchScore = 1;
    let lastReason = 'Chưa chụp được khuôn mặt';

    run.flow.step(
      'FACE',
      'running',
      `${verb} khuôn mặt - nhìn thẳng vào camera`,
    );
    while (Date.now() < deadline) {
      this.throwIfCancelled(run);
      attempt += 1;
      const buffer = await this.cameraCaptureService.capturePhoto(
        camera.ipCamera!,
      );
      if (!buffer) {
        lastReason = 'Không chụp được ảnh từ camera khuôn mặt';
        run.flow.step(
          'FACE',
          'running',
          `${lastReason} - thử lại (lần ${attempt})`,
        );
        await sleep(intervalMs);
        continue;
      }

      const analysis = await this.aiRecognitionService.analyzeFace({
        buffer,
        originalname: 'face.jpg',
      });
      if (!analysis.ok || !analysis.embedding) {
        lastReason = analysis.reason ?? 'Khuôn mặt chưa đạt';
        run.flow.step('FACE', 'running', `${lastReason} (lần ${attempt})`);
        await sleep(intervalMs);
        continue;
      }

      const evidenceImage = analysis.annotated_image ?? toDataUri(buffer);
      if (!expectedEmbedding) {
        run.flow.trace(
          'FACE',
          `Đã chụp khuôn mặt (nét ${Math.round(analysis.sharpness ?? 0)}, ${analysis.processing_time_ms}ms)`,
          'success',
        );
        return {
          evidenceImage,
          faceImage: analysis.face_image,
          embedding: analysis.embedding,
        };
      }

      const verify = await this.aiRecognitionService.verifyFace(
        expectedEmbedding,
        analysis.embedding,
      );
      if (verify.matched) {
        consecutiveMatches += 1;
        lowestMatchScore = Math.min(lowestMatchScore, verify.score);
        if (consecutiveMatches < requiredMatches) {
          run.flow.step(
            'FACE',
            'running',
            `Khớp ${consecutiveMatches}/${requiredMatches} khung hình (điểm ${verify.score.toFixed(3)}) - giữ yên`,
          );
          await sleep(intervalMs);
          continue;
        }
        // Lưu điểm thấp nhất trong chuỗi khớp - con số "tệ nhất" mà vẫn qua, để đối chiếu sau
        run.flow.trace(
          'FACE',
          `Khuôn mặt khớp lúc vào ${requiredMatches} khung liên tiếp - điểm thấp nhất ${lowestMatchScore.toFixed(3)} ≥ ${verify.threshold.toFixed(3)}`,
          'success',
        );
        return {
          evidenceImage,
          faceImage: analysis.face_image,
          embedding: analysis.embedding,
          matchScore: lowestMatchScore,
          matchThreshold: verify.threshold,
        };
      }

      consecutiveMatches = 0;
      lowestMatchScore = 1;
      mismatches += 1;
      lastReason = `Khuôn mặt chưa khớp lúc vào - điểm ${verify.score.toFixed(3)} < ${verify.threshold.toFixed(3)}`;
      if (mismatches >= FACE_MAX_MISMATCHES) {
        throw new WalkInStopped(
          `${lastReason} sau ${mismatches} lần - không phải người đã gửi xe, cần bảo vệ kiểm tra`,
          WalkInDenyCode.FACE_MISMATCH,
          'FAILED',
          {
            faceImage: evidenceImage,
            faceMatchScore: verify.score,
            faceMatchThreshold: verify.threshold,
          },
        );
      }
      run.flow.step(
        'FACE',
        'running',
        `${lastReason} (lần ${mismatches}/${FACE_MAX_MISMATCHES})`,
      );
      await sleep(intervalMs);
    }

    throw new WalkInStopped(
      `Hết ${Math.round(timeoutMs / 1000)}s mà chưa ${expectedEmbedding ? 'xác minh' : 'chụp'} được khuôn mặt: ${lastReason}`,
      WalkInDenyCode.FACE_TIMEOUT,
    );
  }

  /** Đọc biển số, tự thử lại vài lần vì xe có thể chưa dừng hẳn trước camera. */
  private async capturePlate(
    run: WalkInRun,
    camera: CameraConfig,
    filename: string,
  ): Promise<CapturedPlate> {
    const minConfidence = this.vehicleCheckinService.getMinPlateConfidence();
    let lastReason = 'Chưa đọc được biển số';

    for (let attempt = 1; attempt <= PLATE_MAX_ATTEMPTS; attempt += 1) {
      this.throwIfCancelled(run);
      run.flow.step(
        'AI',
        'running',
        `Chụp ảnh + đọc biển số (lần ${attempt}/${PLATE_MAX_ATTEMPTS})`,
      );
      const buffer = await this.cameraCaptureService.capturePhoto(
        camera.ipCamera!,
      );
      if (!buffer) {
        lastReason = 'Không chụp được ảnh từ camera biển số';
      } else {
        const result = await this.aiRecognitionService.recognizePlate({
          buffer,
          originalname: filename,
        });
        const confidence = result.confidence ?? 0;
        if (
          result.success &&
          result.plate_text &&
          confidence >= minConfidence
        ) {
          run.flow.trace(
            'AI',
            `Đọc được ${result.plate_text} · tin cậy ${(confidence * 100).toFixed(0)}%`,
            'success',
          );
          return {
            plate: result.plate_text,
            image: result.annotated_image ?? toDataUri(buffer),
          };
        }
        lastReason = result.plate_text
          ? `Đọc được ${result.plate_text} nhưng tin cậy ${(confidence * 100).toFixed(0)}% thấp hơn ngưỡng`
          : (result.message ?? 'AI không đọc được biển số');
      }
      if (attempt < PLATE_MAX_ATTEMPTS) {
        await sleep(PLATE_RETRY_DELAY_MS);
      }
    }
    throw new WalkInStopped(
      `${lastReason} sau ${PLATE_MAX_ATTEMPTS} lần - cần bảo vệ xử lý`,
      WalkInDenyCode.PLATE_UNREADABLE,
    );
  }

  private async requireCamera(
    run: WalkInRun,
    step: 'FACE' | 'AI',
    type: CameraType,
  ): Promise<CameraConfig> {
    const camera = await this.repository.findCameraByType(type);
    if (!camera?.ipCamera) {
      run.flow.step(step, 'running', `Tìm camera loại ${type}`);
      throw new WalkInStopped(
        `${VehicleCheckinErrorMessage.CAMERA_NOT_CONFIGURED} - loại ${type}`,
        WalkInDenyCode.CAMERA_NOT_CONFIGURED,
      );
    }
    return camera;
  }

  private async findOrCreateVehicle(plate: string): Promise<Vehicle> {
    const existing = await this.repository.findVehicleByNormalizedPlate(
      normalizePlate(plate),
    );
    if (existing) {
      return existing;
    }
    // Biển lạ: tạo xe không chủ - sau này khách đăng ký tài khoản thì gắn chủ vào (registerMyVehicle)
    const vehicle = new Vehicle();
    vehicle.plate = plate;
    vehicle.userId = null;
    vehicle.isDefault = false;
    vehicle.isDelete = false;
    return this.repository.saveVehicle(vehicle);
  }

  private throwIfCancelled(run: WalkInRun): void {
    if (run.cancelled) {
      throw new WalkInStopped(
        'Bảo vệ đã huỷ lượt này',
        WalkInDenyCode.CANCELLED,
        'CANCELLED',
      );
    }
  }

  /** Lượt dừng thì báo firmware về rảnh ngay (không phải chờ hết timeout). */
  private denyGate(
    direction: WalkInDirection,
    reason: string,
    code: WalkInDenyCode,
  ): void {
    this.mqttService.publish(
      direction === 'entry'
        ? VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_BARRIER_COMMAND
        : VEHICLE_CHECKIN_MQTT_TOPICS.EXIT_BARRIER_COMMAND,
      { action: 'DENY', cardUid: '', reason, code },
    );
  }

  private emitResult(
    run: WalkInRun,
    result: Omit<WalkInResultPayload, 'runId' | 'direction'>,
  ): void {
    this.gateMonitorGateway.broadcastWalkInResult({
      runId: run.id,
      direction: run.direction,
      ...result,
    });
    this.logger.log(
      `[WALK-IN] ${run.id} ${run.direction}: ${result.outcome} - ${result.message}`,
    );
  }
}

function toCameraDto(camera: CameraConfig | null): WalkInCameraDto | null {
  if (!camera) {
    return null;
  }
  return {
    cameraCode: camera.cameraCode,
    captureUrl: camera.ipCamera ?? null,
    streamUrl: camera.streamUrl ?? null,
  };
}
