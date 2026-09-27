import {
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UserRepository } from '../../auth/data-access/user.repository';
import { PaymentService } from '../../payment/feature/payment.service';
import { ReputationService } from '../../reputation/feature/reputation.service';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import type {
  DevFlowEvent,
  DevFlowStepStatus,
} from '../dto/dev-parking-flow.dto';
import type {
  FlowTrace,
  FlowTraceLevel,
  ParkingFlowStep,
} from '../util/flow-trace';
import { toParkingSessionResponseDto } from '../util/vehicle-checkin.mapper';
import { normalizePlate } from '../util/plate-normalizer.util';
import { AiRecognitionService } from './ai-recognition.service';
import { DevParkingFlowGateway } from './dev-parking-flow.gateway';
import { VehicleCheckinService } from './vehicle-checkin.service';

const LEVEL_TO_STATUS: Record<FlowTraceLevel, DevFlowStepStatus> = {
  info: 'success',
  success: 'success',
  warn: 'warn',
  error: 'error',
};

/**
 * Ghi lại 1 lần chạy: vừa phát từng sự kiện qua WebSocket (để web vẽ tiến trình ngay lúc đang
 * chạy), vừa giữ đủ danh sách để trả trong response (web vẫn có kết quả nếu lỡ mất socket).
 */
class FlowRun {
  readonly events: DevFlowEvent[] = [];
  /** Bước đang chạy - lỗi hệ thống giữa chừng thì đánh dấu đỏ đúng bước này. */
  currentStep: ParkingFlowStep | null = null;

  constructor(
    private readonly runId: string,
    private readonly publish: (event: DevFlowEvent) => void,
  ) {}

  step(
    step: ParkingFlowStep,
    status: DevFlowStepStatus,
    message: string,
  ): void {
    this.currentStep = status === 'running' ? step : null;
    this.push({
      runId: this.runId,
      kind: 'step',
      step,
      status,
      message,
      at: now(),
    });
  }

  log(
    level: FlowTraceLevel,
    message: string,
    step: ParkingFlowStep | null = null,
    data?: Record<string, unknown>,
  ): void {
    this.push({
      runId: this.runId,
      kind: 'log',
      level,
      step,
      message,
      at: now(),
      data,
    });
  }

  /** Nối FlowTrace của VehicleCheckinService vào run: mỗi dòng trace = 1 log + trạng thái bước. */
  readonly trace: FlowTrace = (step, message, level = 'info', data) => {
    this.log(level, message, step, data);
    this.step(step, LEVEL_TO_STATUS[level], message);
  };

  private push(event: DevFlowEvent): void {
    this.events.push(event);
    this.publish(event);
  }
}

/** Gợi ý cho dev tuỳ AI dừng ở bước nào (khoanh vùng hay đọc ký tự). */
function aiFailureHint(detected: boolean): string {
  return detected
    ? 'Đã khoanh được vùng biển nhưng OCR không đọc ra ký tự - thử ảnh nét hơn, biển không bị loá/che.'
    : 'Model không thấy vùng nào đủ tin cậy là biển số (ngưỡng DETECTION_CONFIDENCE_THRESHOLD trong .env của AI service) - thử ảnh chụp gần, thẳng, biển chiếm phần lớn khung hình.';
}

function now(): string {
  return new Date().toISOString();
}

/** Lỗi nghiệp vụ dừng luồng - khác lỗi hệ thống, message được hiện nguyên cho dev đọc. */
class FlowStopped extends Error {}

// ============================================================
// Trang "Test luồng gửi xe" (web, chỉ ADMIN). Chạy ĐÚNG logic của cổng thật - nhận diện AI,
// VehicleCheckinService.openSession/closeSession (tính phí, gói, ví, phạt qua đêm, uy tín,
// thông báo) - chỉ khác là cho chọn giờ vào/ra giả lập và báo lại từng bước.
// ============================================================
@Injectable()
export class DevParkingFlowService {
  private readonly logger = new Logger(DevParkingFlowService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly vehicleCheckinService: VehicleCheckinService,
    private readonly repository: VehicleCheckinRepository,
    private readonly aiRecognitionService: AiRecognitionService,
    private readonly userRepository: UserRepository,
    @Inject(forwardRef(() => PaymentService))
    private readonly paymentService: PaymentService,
    private readonly reputationService: ReputationService,
    private readonly gateway: DevParkingFlowGateway,
  ) {}

  /** Trang dev can thiệp thẳng vào ví/phiên thật - không bao giờ được chạy ở production. */
  assertDevEnvironment(): void {
    if (this.configService.get<string>('NODE_ENV') === 'production') {
      throw new ForbiddenException('Chỉ dùng được ở môi trường dev');
    }
  }

  async getOverview(userId: number) {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }
    const [
      wallet,
      activePackage,
      packages,
      vehicles,
      current,
      history,
      reputation,
    ] = await Promise.all([
      this.paymentService.getWallet(userId),
      this.paymentService.getActivePackage(userId),
      this.paymentService.listUserPackages(userId),
      this.repository.findVehiclesByUserId(userId),
      this.vehicleCheckinService.getMyCurrentSession(userId),
      this.vehicleCheckinService.getMySessionHistory(userId, 1, 10),
      this.reputationService.getUserScore(userId, { page: 1, limit: 8 }),
    ]);

    return {
      user: {
        id: user.id,
        fullName: user.fullName ?? null,
        email: user.email,
        phoneNumber: user.phoneNumber ?? null,
        role: user.role,
        reputationPoint: user.reputationPoint,
      },
      wallet,
      activePackage,
      packages,
      vehicles: vehicles.map((vehicle) => ({
        id: vehicle.id,
        plate: vehicle.plate,
        isDefault: vehicle.isDefault ?? false,
      })),
      currentSession: current,
      sessions: history.items,
      reputation,
    };
  }

  setWallet(userId: number, balance: number) {
    return this.paymentService.devSetBalance(userId, balance);
  }

  async checkin(
    adminUserId: number,
    params: {
      userId: number;
      runId: string;
      entryTime?: string;
      image?: Express.Multer.File;
    },
  ) {
    const run = this.startRun(adminUserId, params.runId);
    const entryTime = params.entryTime
      ? new Date(params.entryTime)
      : new Date();

    try {
      if (!params.image) {
        throw new FlowStopped('Chưa chọn ảnh biển số');
      }
      run.log(
        'info',
        `Bắt đầu check-in userId=${params.userId}, giờ vào ${entryTime.toISOString()}`,
      );

      const recognition = await this.recognize(run, params.image);

      run.step('MATCH', 'running', 'Đối chiếu với xe đã đăng ký');
      const vehicles = await this.repository.findVehiclesByUserId(
        params.userId,
      );
      const vehicle = vehicles.find(
        (item) =>
          normalizePlate(item.plate) === normalizePlate(recognition.plate),
      );
      if (!vehicle) {
        throw new FlowStopped(
          vehicles.length
            ? `Biển ${recognition.plate} không thuộc tài khoản (xe đã đăng ký: ${vehicles.map((v) => v.plate).join(', ')})`
            : 'Tài khoản chưa đăng ký xe nào',
          { cause: 'MATCH' },
        );
      }
      run.trace(
        'MATCH',
        `Khớp xe #${vehicle.id} (${vehicle.plate})`,
        'success',
      );

      run.step('SESSION', 'running', 'Kiểm tra phiên đang mở');
      const open = await this.repository.findCurrentSessionByUserId(
        params.userId,
      );
      if (open) {
        throw new FlowStopped(
          `Tài khoản đang có xe trong bãi (phiên #${open.id})`,
          {
            cause: 'SESSION',
          },
        );
      }
      run.trace('SESSION', 'Không có phiên nào đang mở', 'success');

      const saved = await this.vehicleCheckinService.openSession({
        vehicleId: vehicle.id,
        userId: params.userId,
        plate: recognition.plate,
        entryImage: recognition.annotatedImage,
        entryTime,
        trace: run.trace,
      });
      run.log(
        'success',
        'Check-in hoàn tất - phí sẽ tính lúc ra, chưa trừ tiền',
      );

      return {
        ok: true as const,
        runId: params.runId,
        events: run.events,
        recognition,
        session: toParkingSessionResponseDto(saved),
      };
    } catch (error) {
      return this.failRun(run, params.runId, error);
    }
  }

  async checkout(
    adminUserId: number,
    params: {
      userId: number;
      runId: string;
      exitTime: string;
      image?: Express.Multer.File;
    },
  ) {
    const run = this.startRun(adminUserId, params.runId);
    const exitTime = new Date(params.exitTime);

    try {
      if (!params.image) {
        throw new FlowStopped('Chưa chọn ảnh biển số');
      }
      run.log(
        'info',
        `Bắt đầu check-out userId=${params.userId}, giờ ra ${exitTime.toISOString()}`,
      );

      run.step('SESSION', 'running', 'Tìm phiên đang gửi');
      const session = await this.repository.findCurrentSessionByUserId(
        params.userId,
      );
      if (!session) {
        throw new FlowStopped('Tài khoản không có xe nào đang gửi', {
          cause: 'SESSION',
        });
      }
      if (exitTime <= session.entryTime) {
        throw new FlowStopped(
          `Giờ ra phải sau giờ vào (${session.entryTime.toISOString()})`,
          { cause: 'SESSION' },
        );
      }
      run.trace(
        'SESSION',
        `Phiên #${session.id} - biển ${session.entryPlate}`,
        'success',
      );

      const recognition = await this.recognize(run, params.image);

      run.step('MATCH', 'running', 'Đối chiếu biển số lúc vào');
      if (
        normalizePlate(recognition.plate) !== normalizePlate(session.entryPlate)
      ) {
        throw new FlowStopped(
          `Biển ra ${recognition.plate} khác biển lúc vào ${session.entryPlate}`,
          { cause: 'MATCH' },
        );
      }
      run.trace('MATCH', 'Biển số khớp lúc vào', 'success');

      const walletBefore = await this.paymentService.getWallet(params.userId);
      const outcome = await this.vehicleCheckinService.closeSession(session, {
        exitTime,
        exitPlate: recognition.plate,
        exitImage: recognition.annotatedImage,
        trace: run.trace,
      });
      const walletAfter = await this.paymentService.getWallet(params.userId);
      run.log(
        'success',
        `Check-out hoàn tất - thu ${outcome.fee.toLocaleString('vi-VN')}đ`,
      );

      return {
        ok: true as const,
        runId: params.runId,
        events: run.events,
        recognition,
        session: toParkingSessionResponseDto(outcome.saved),
        charge: outcome.charge,
        coveredByPackage: outcome.coveredByPackage,
        fee: outcome.fee,
        paymentMethod: outcome.paymentMethod,
        transactionId: outcome.transactionId ?? null,
        reputationPenalty: outcome.reputationPenalty,
        wallet: { before: walletBefore.balance, after: walletAfter.balance },
      };
    } catch (error) {
      return this.failRun(run, params.runId, error);
    }
  }

  private startRun(adminUserId: number, runId: string): FlowRun {
    return new FlowRun(runId, (event) => this.gateway.emit(adminUserId, event));
  }

  private async recognize(run: FlowRun, image: Express.Multer.File) {
    run.step('AI', 'running', 'Gửi ảnh sang AI nhận diện biển số');
    const startedAt = Date.now();
    const result = await this.aiRecognitionService.recognizePlate(image);
    const tookMs = Date.now() - startedAt;
    const minConfidence = this.vehicleCheckinService.getMinPlateConfidence();

    if (!result.success || !result.plate_text) {
      // Giữ nguyên lý do AI trả về - "không phát hiện được" và "không đọc được ký tự" cần xử lý khác nhau
      const reason = result.message ?? 'AI không trả lý do';
      run.log('warn', aiFailureHint(result.detection !== null), 'AI', {
        processingTimeMs: result.processing_time_ms,
        detection: result.detection,
      });
      throw new FlowStopped(
        `AI không đọc được biển số: ${reason} (${tookMs}ms)`,
        {
          cause: 'AI',
        },
      );
    }
    const confidence = result.confidence ?? 0;
    if (confidence < minConfidence) {
      throw new FlowStopped(
        `Độ tin cậy ${(confidence * 100).toFixed(0)}% thấp hơn ngưỡng ${(minConfidence * 100).toFixed(0)}% - biển đọc được: ${result.plate_text}`,
        { cause: 'AI' },
      );
    }
    run.trace(
      'AI',
      `Đọc được ${result.plate_text} · tin cậy ${(confidence * 100).toFixed(0)}% · ${tookMs}ms`,
      'success',
      { plate: result.plate_text, confidence, tookMs },
    );
    return {
      plate: result.plate_text,
      confidence,
      annotatedImage: result.annotated_image ?? null,
    };
  }

  /** Luồng dừng: đánh dấu đúng bước lỗi + log, trả về để web hiện popup thất bại. */
  private failRun(run: FlowRun, runId: string, error: unknown) {
    const step =
      (error instanceof FlowStopped
        ? (error.cause as ParkingFlowStep | undefined)
        : undefined) ??
      run.currentStep ??
      null;
    const message =
      error instanceof FlowStopped
        ? error.message
        : `Lỗi hệ thống: ${(error as Error).message}`;
    if (!(error instanceof FlowStopped)) {
      this.logger.error(
        `[DEV FLOW] ${runId}: ${(error as Error).stack ?? message}`,
      );
    }
    if (step) {
      run.step(step, 'error', message);
    }
    run.log('error', message, step);
    return { ok: false as const, runId, events: run.events, error: message };
  }
}
