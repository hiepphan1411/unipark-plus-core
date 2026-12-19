import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import Redis from 'ioredis';
import { DataSource } from 'typeorm';
import { REDIS_CLIENT } from '../../../database/redis.module';
import { MqttService } from '../../../mqtt/mqtt.service';
import { UserRole } from '../../auth/util/auth.constants';
import { NotificationService } from '../../notification/feature/notification.service';
import {
  NotificationDelivery,
  NotificationType,
} from '../../notification/util/notification.constants';
import { SystemService } from '../../system/feature/system/system.service';
import { HealthComponentDto, SystemHealthDto } from '../dto/system-health.dto';
import {
  BACKUP_LOG,
  BACKUP_MAX_AGE_HOURS,
  CHECK_TIMEOUT_MS,
  DISK_DOWN_FREE_RATIO,
  DISK_WARN_FREE_RATIO,
  FAILURES_BEFORE_ALERT,
  GATE_CONTROLLER_STATUS_TOPIC,
  HEALTH_STATE_LABELS,
  MAX_RECENT_EVENTS,
  MEMORY_WARN_FREE_RATIO,
  SLOW_RESPONSE_MS,
  SYSTEM_HEALTH_LOG_CONTEXT,
  type HealthState,
} from '../util/monitoring.constants';

interface CheckResult {
  key: string;
  label: string;
  critical: boolean;
  state: HealthState;
  detail: string;
  latencyMs: number | null;
}

interface TrackedState {
  /** Trạng thái đã báo cho admin (đã qua bộ lọc chập chờn) */
  reported: HealthState;
  since: Date;
  /** Số lần liên tiếp đọc ra khác trạng thái đã báo */
  pendingCount: number;
  pendingState: HealthState | null;
}

/**
 * Tự kiểm tra máy chủ mỗi phút (SystemHealthCron) và báo quản trị viên khi một thành phần đổi
 * trạng thái. Không thay được giám sát từ bên ngoài: máy chủ sập hẳn thì không tự báo được - việc
 * đó do GitHub Actions uptime-check gọi /health mỗi 5 phút.
 */
@Injectable()
export class SystemHealthService implements OnModuleInit {
  private readonly logger = new Logger(SystemHealthService.name);
  private readonly startedAt = new Date();
  private readonly tracked = new Map<string, TrackedState>();
  private gateController: { state: string | null; at: Date | null } = {
    state: null,
    at: null,
  };
  private lastSnapshot: SystemHealthDto | null = null;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly mqttService: MqttService,
    private readonly configService: ConfigService,
    private readonly notificationService: NotificationService,
    private readonly systemService: SystemService,
  ) {}

  // #region Khởi động, kiểm tra
  onModuleInit(): void {
    this.mqttService.subscribe(
      GATE_CONTROLLER_STATUS_TOPIC,
      (_payload, meta) => {
        this.gateController = { state: meta.raw.trim(), at: new Date() };
      },
      { plainText: true },
    );
  }

  /** Chạy tất cả kiểm tra; cron gọi với alert = true, màn web gọi xem ngay thì không báo. */
  async check(alert = false): Promise<SystemHealthDto> {
    const results = await Promise.all([
      this.checkPostgres(),
      this.checkRedis(),
      this.checkMqtt(),
      this.checkGateController(),
      this.checkAiService(),
      this.checkDisk(),
      this.checkMemory(),
      this.checkBackup(),
    ]);
    if (alert) {
      await this.trackAndAlert(results);
    }
    const snapshot = await this.toSnapshot(results);
    this.lastSnapshot = snapshot;
    return snapshot;
  }

  getLastSnapshot(): SystemHealthDto | null {
    return this.lastSnapshot;
  }
  // #endregion

  // #region Cảnh báo
  private async trackAndAlert(results: CheckResult[]): Promise<void> {
    const now = new Date();
    for (const result of results) {
      const tracked = this.tracked.get(result.key);
      if (!tracked) {
        // Lần đầu sau khi khởi động chỉ làm mốc - không báo "đã hoạt động lại" cho mọi thứ
        this.tracked.set(result.key, {
          reported: result.state,
          since: now,
          pendingCount: 0,
          pendingState: null,
        });
        if (result.state === 'down' && result.critical) {
          await this.alert(result, null);
        }
        continue;
      }
      if (result.state === tracked.reported || result.state === 'unknown') {
        tracked.pendingCount = 0;
        tracked.pendingState = null;
        continue;
      }
      tracked.pendingCount =
        tracked.pendingState === result.state ? tracked.pendingCount + 1 : 1;
      tracked.pendingState = result.state;
      // Hồi phục báo ngay; xấu đi phải lặp lại mới báo (chập chờn một phút không đáng làm phiền)
      const improving = rank(result.state) < rank(tracked.reported);
      if (!improving && tracked.pendingCount < FAILURES_BEFORE_ALERT) {
        continue;
      }
      const previous = tracked.reported;
      tracked.reported = result.state;
      tracked.since = now;
      tracked.pendingCount = 0;
      tracked.pendingState = null;
      await this.alert(result, previous);
    }
  }

  private async alert(
    result: CheckResult,
    previous: HealthState | null,
  ): Promise<void> {
    const recovered = result.state === 'up';
    const title = recovered
      ? `${result.label} đã hoạt động lại`
      : `${result.label}: ${HEALTH_STATE_LABELS[result.state].toLowerCase()}`;
    const message = `${title}. ${result.detail}${previous ? ` (trước đó: ${HEALTH_STATE_LABELS[previous].toLowerCase()})` : ''}`;
    this.logger[recovered ? 'log' : 'warn'](`[HEALTH] ${message}`);
    await this.systemService.record({
      level: recovered ? 'INFO' : result.state === 'down' ? 'ERROR' : 'WARN',
      context: SYSTEM_HEALTH_LOG_CONTEXT,
      message,
    });
    // Ngừng hẳn thành phần quan trọng mới push; còn lại chỉ vào hộp thư + cảnh báo trên web
    const urgent = result.state === 'down' && result.critical;
    void this.notificationService
      .sendToRole({
        role: UserRole.ADMIN,
        type: NotificationType.SYSTEM_HEALTH_ALERT,
        title,
        body: result.detail,
        delivery: urgent
          ? NotificationDelivery.PUSH
          : NotificationDelivery.INBOX,
        data: {
          component: result.key,
          state: result.state,
          ...(urgent ? { severity: 'urgent' } : {}),
        },
      })
      .catch((error: Error) =>
        this.logger.error(`Gửi cảnh báo sức khoẻ thất bại: ${error.message}`),
      );
  }
  // #endregion

  // #region Snapshot
  private async toSnapshot(results: CheckResult[]): Promise<SystemHealthDto> {
    const logs = await this.systemService
      .getLogsByContext(SYSTEM_HEALTH_LOG_CONTEXT, MAX_RECENT_EVENTS)
      .catch(() => []);
    const components: HealthComponentDto[] = results.map((r) => ({
      key: r.key,
      label: r.label,
      state: r.state,
      stateLabel: HEALTH_STATE_LABELS[r.state],
      critical: r.critical,
      detail: r.detail,
      latencyMs: r.latencyMs,
      since: this.tracked.get(r.key)?.since.toISOString() ?? null,
    }));
    return {
      overall: overallState(results),
      checkedAt: new Date().toISOString(),
      startedAt: this.startedAt.toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      components,
      events: logs.map((log) => ({
        time: new Date(log.time).toISOString(),
        message: log.message,
      })),
    };
  }
  // #endregion

  // #region Kiểm tra từng thành phần
  private async checkPostgres(): Promise<CheckResult> {
    const base = {
      key: 'postgres',
      label: 'Cơ sở dữ liệu PostgreSQL',
      critical: true,
    };
    const started = Date.now();
    try {
      await withTimeout(this.dataSource.query('SELECT 1'));
      return timed(base, started);
    } catch (error) {
      return down(base, error);
    }
  }

  private async checkRedis(): Promise<CheckResult> {
    const base = {
      key: 'redis',
      label: 'Redis (phiên đăng nhập, khoá làn)',
      critical: true,
    };
    const started = Date.now();
    try {
      const pong = await withTimeout(this.redis.ping());
      return pong === 'PONG'
        ? timed(base, started)
        : {
            ...base,
            state: 'down',
            detail: `Phản hồi lạ: ${pong}`,
            latencyMs: null,
          };
    } catch (error) {
      return down(base, error);
    }
  }

  private checkMqtt(): Promise<CheckResult> {
    const connected = this.mqttService.isConnected();
    return Promise.resolve({
      key: 'mqtt',
      label: 'MQTT broker (kết nối thiết bị cổng)',
      critical: true,
      state: connected ? 'up' : 'down',
      detail: connected
        ? 'Backend đang kết nối broker'
        : 'Backend mất kết nối broker',
      latencyMs: null,
    });
  }

  private checkGateController(): Promise<CheckResult> {
    const base = {
      key: 'gate-controller',
      label: 'Bộ điều khiển cổng (ESP32)',
      critical: true,
      latencyMs: null,
    };
    const { state, at } = this.gateController;
    if (!state) {
      return Promise.resolve({
        ...base,
        state: 'unknown',
        detail: 'Chưa nhận trạng thái nào từ thiết bị',
      });
    }
    const when = at ? ` (cập nhật ${formatClock(at)})` : '';
    return Promise.resolve(
      state === 'online'
        ? { ...base, state: 'up', detail: `Thiết bị đang trực tuyến${when}` }
        : {
            ...base,
            state: 'down',
            detail: `Thiết bị ngoại tuyến - mất điện hoặc mất mạng${when}`,
          },
    );
  }

  private async checkAiService(): Promise<CheckResult> {
    // AI hỏng thì cổng vẫn chạy được bằng bảo vệ nhập tay - không xếp vào loại quan trọng
    const base = {
      key: 'ai-service',
      label: 'Dịch vụ AI nhận diện',
      critical: false,
    };
    const url = this.configService.get<string>('AI_SERVICE_URL');
    if (!url) {
      return {
        ...base,
        state: 'unknown',
        detail: 'Chưa cấu hình AI_SERVICE_URL',
        latencyMs: null,
      };
    }
    const started = Date.now();
    try {
      const res = await fetch(`${url.replace(/\/$/, '')}/health`, {
        signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
        headers: { 'ngrok-skip-browser-warning': '1' },
      });
      if (!res.ok) {
        return {
          ...base,
          state: 'down',
          detail: `HTTP ${res.status}`,
          latencyMs: null,
        };
      }
      return timed(base, started, 3_000);
    } catch (error) {
      return down(base, error);
    }
  }

  private async checkDisk(): Promise<CheckResult> {
    const base = {
      key: 'disk',
      label: 'Ổ đĩa máy chủ',
      critical: true,
      latencyMs: null,
    };
    try {
      const stat = await fs.statfs(path.parse(process.cwd()).root);
      const total = stat.blocks * stat.bsize;
      const free = stat.bavail * stat.bsize;
      const ratio = total > 0 ? free / total : 1;
      const detail = `Còn trống ${formatBytes(free)} / ${formatBytes(total)} (${Math.round(ratio * 100)}%)`;
      const state: HealthState =
        ratio < DISK_DOWN_FREE_RATIO
          ? 'down'
          : ratio < DISK_WARN_FREE_RATIO
            ? 'degraded'
            : 'up';
      return { ...base, state, detail };
    } catch (error) {
      return { ...base, state: 'unknown', detail: asMessage(error) };
    }
  }

  private checkMemory(): Promise<CheckResult> {
    const total = os.totalmem();
    const free = os.freemem();
    const ratio = free / total;
    const heap = process.memoryUsage().rss;
    const [load1] = os.loadavg();
    return Promise.resolve({
      key: 'memory',
      label: 'RAM và CPU máy chủ',
      critical: false,
      state: ratio < MEMORY_WARN_FREE_RATIO ? 'degraded' : 'up',
      detail: `RAM trống ${formatBytes(free)} / ${formatBytes(total)}, backend dùng ${formatBytes(heap)}, tải CPU 1 phút ${load1.toFixed(2)} (${os.cpus().length} nhân)`,
      latencyMs: null,
    });
  }

  /**
   * Thư mục backup chỉ tài khoản postgres đọc được - đọc log của cron backup (ai cũng đọc được),
   * mỗi lượt thành công ghi một dòng "<thời điểm> OK <file> <dung lượng>".
   */
  private async checkBackup(): Promise<CheckResult> {
    const base = {
      key: 'backup',
      label: 'Sao lưu cơ sở dữ liệu hằng đêm',
      critical: false,
      latencyMs: null,
    };
    try {
      const lines = (await fs.readFile(BACKUP_LOG, 'utf8')).trim().split('\n');
      const last = [...lines].reverse().find((line) => / OK /.test(line));
      if (!last) {
        return {
          ...base,
          state: 'down',
          detail: 'Log sao lưu chưa có lượt thành công nào',
        };
      }
      const [stamp, , file, size] = last.split(/\s+/);
      const at = new Date(stamp);
      const ageHours = (Date.now() - at.getTime()) / 3_600_000;
      return {
        ...base,
        state:
          Number.isNaN(ageHours) || ageHours > BACKUP_MAX_AGE_HOURS
            ? 'down'
            : 'up',
        detail: `Bản mới nhất lúc ${formatDateTime(at)}, ${size ?? ''} (${path.basename(file ?? '')})`,
      };
    } catch (error) {
      // Máy dev không có log backup - không coi là lỗi
      return {
        ...base,
        state: 'unknown',
        detail: `Không đọc được ${BACKUP_LOG}: ${asMessage(error)}`,
      };
    }
  }
  // #endregion
}

// #region Hàm phụ ngoài class
function rank(state: HealthState): number {
  return { up: 0, unknown: 0, degraded: 1, down: 2 }[state];
}

function overallState(results: CheckResult[]): HealthState {
  if (results.some((r) => r.critical && r.state === 'down')) return 'down';
  if (results.some((r) => r.state === 'down' || r.state === 'degraded'))
    return 'degraded';
  return 'up';
}

function timed(
  base: { key: string; label: string; critical: boolean },
  started: number,
  slowMs = SLOW_RESPONSE_MS,
): CheckResult {
  const latencyMs = Date.now() - started;
  return {
    ...base,
    state: latencyMs > slowMs ? 'degraded' : 'up',
    detail:
      latencyMs > slowMs
        ? `Phản hồi chậm ${latencyMs} ms`
        : `Phản hồi ${latencyMs} ms`,
    latencyMs,
  };
}

function down(
  base: { key: string; label: string; critical: boolean },
  error: unknown,
): CheckResult {
  return { ...base, state: 'down', detail: asMessage(error), latencyMs: null };
}

function withTimeout<T>(promise: Promise<T>): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(
        () =>
          reject(
            new Error(`Quá ${CHECK_TIMEOUT_MS / 1000} giây không phản hồi`),
          ),
        CHECK_TIMEOUT_MS,
      ),
    ),
  ]);
}

function asMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatBytes(bytes: number): string {
  const gb = bytes / 1024 ** 3;
  return gb >= 1
    ? `${gb.toFixed(1)} GB`
    : `${Math.round(bytes / 1024 ** 2)} MB`;
}

// Giờ Việt Nam cố định - server chạy múi giờ UTC
function formatClock(date: Date): string {
  return date.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  });
}

function formatDateTime(date: Date): string {
  return date.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  });
}
// #endregion
