import type {
  DevFlowEvent,
  DevFlowStepStatus,
} from '../dto/dev-parking-flow.dto';
import type { FlowTrace, FlowTraceLevel, ParkingFlowStep } from './flow-trace';

const LEVEL_TO_STATUS: Record<FlowTraceLevel, DevFlowStepStatus> = {
  info: 'success',
  success: 'success',
  warn: 'warn',
  error: 'error',
};

/**
 * Ghi lại 1 lần chạy luồng vào/ra: vừa phát từng sự kiện ra ngoài (WebSocket) để web vẽ tiến
 * trình ngay lúc đang chạy, vừa giữ đủ danh sách để trả trong response. Dùng chung cho trang
 * test luồng của dev (/ws/dev-flow) và cổng thật (/ws/gate-monitor).
 */
export class FlowRun {
  readonly events: DevFlowEvent[] = [];
  /** Bước đang chạy - lỗi hệ thống giữa chừng thì đánh dấu đỏ đúng bước này. */
  currentStep: ParkingFlowStep | null = null;

  constructor(
    readonly runId: string,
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
      at: new Date().toISOString(),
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
      at: new Date().toISOString(),
      data,
    });
  }

  /** Nối FlowTrace của VehicleCheckinService vào run: mỗi dòng trace = 1 log + trạng thái bước. */
  readonly trace: FlowTrace = (step, message, level = 'info', data) => {
    this.log(level, message, step, data);
    this.step(step, LEVEL_TO_STATUS[level], message);
  };

  /** Dừng luồng tại 1 bước: tô đỏ bước đó + ghi log lỗi. */
  fail(step: ParkingFlowStep | null, message: string): void {
    if (step) {
      this.step(step, 'error', message);
    }
    this.log('error', message, step);
  }

  private push(event: DevFlowEvent): void {
    this.events.push(event);
    this.publish(event);
  }
}
