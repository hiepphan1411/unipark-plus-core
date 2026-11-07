import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { MqttService } from '../../../mqtt/mqtt.service';
import { MonitorStateRepository } from '../data-access/monitor-state.repository';
import type { MonitorZone } from '../data-access/monitor-zone.entity';
import { ParkingConfigRepository } from '../data-access/parking-config.repository';
import {
  MAX_CONCURRENT_ZONE_RUNS,
  SURVEILLANCE_MQTT_TOPICS,
  ZONE_CACHE_TTL_MS,
} from '../util/parking-monitor.constants';
import { ViolationLifecycleService } from './violation-lifecycle.service';
import { ZoneMonitorService } from './zone-monitor.service';

// Topic: unipark/surveillance/<cameraCode>/<loại>
function cameraCodeOf(topic: string): string {
  return topic.split('/')[2] ?? '';
}

/**
 * Nhịp tim của giám sát: mỗi giây xem vùng nào tới lượt chụp (nhịp thích ứng theo ZoneMonitorService),
 * camera báo chuyển động thì chụp ngay; cứ 5 giây chạy việc định kỳ (nhắc hạn, huỷ vi phạm quá cũ).
 */
@Injectable()
export class ParkingMonitorScheduler implements OnModuleInit {
  private readonly logger = new Logger(ParkingMonitorScheduler.name);
  private zones: MonitorZone[] = [];
  private zonesLoadedAt = 0;
  private readonly nextRunAt = new Map<string, number>();
  private activeRuns = 0;
  private ticking = false;
  private tickCount = 0;

  constructor(
    private readonly configService: ConfigService,
    private readonly mqtt: MqttService,
    private readonly configRepository: ParkingConfigRepository,
    private readonly state: MonitorStateRepository,
    private readonly monitor: ZoneMonitorService,
    private readonly lifecycle: ViolationLifecycleService,
  ) {}

  private get enabled(): boolean {
    return this.configService.get<boolean>('PARKING_MONITOR_ENABLED') !== false;
  }

  onModuleInit(): void {
    if (!this.enabled) {
      this.logger.warn(
        'Giám sát đậu xe đang tắt (PARKING_MONITOR_ENABLED=false)',
      );
      return;
    }
    this.mqtt.subscribe(
      SURVEILLANCE_MQTT_TOPICS.MOTION,
      (_payload, meta) => this.onMotion(cameraCodeOf(meta.topic)),
      { quiet: true },
    );
    this.mqtt.subscribe(
      SURVEILLANCE_MQTT_TOPICS.HEARTBEAT,
      (payload, meta) => {
        const hb = (payload ?? {}) as { rssi?: number; uptime?: number };
        void this.state.setHeartbeat(cameraCodeOf(meta.topic), {
          rssi: hb.rssi ?? null,
          uptime: hb.uptime ?? null,
          at: new Date().toISOString(),
        });
      },
      { quiet: true },
    );
    // LWT của firmware: {"online": false} khi rớt mạng
    this.mqtt.subscribe(SURVEILLANCE_MQTT_TOPICS.STATUS, (payload, meta) => {
      if ((payload as { online?: boolean })?.online === false) {
        void this.state.clearHeartbeat(cameraCodeOf(meta.topic));
      } else {
        this.onMotion(cameraCodeOf(meta.topic));
      }
    });
  }

  /** Cấu hình vùng vừa đổi - nạp lại danh sách và chụp lại ngay. */
  invalidate(zoneId?: string): void {
    this.zonesLoadedAt = 0;
    if (zoneId) this.nextRunAt.set(zoneId, 0);
  }

  private onMotion(cameraCode: string): void {
    const zone = this.zones.find((z) => z.camera?.cameraCode === cameraCode);
    if (!zone) return;
    this.monitor.markMotion(zone.id);
    this.nextRunAt.set(zone.id, 0);
  }

  @Interval(1000)
  async tick(): Promise<void> {
    if (!this.enabled || this.ticking) return;
    this.ticking = true;
    try {
      await this.refreshZones();
      const now = Date.now();
      for (const zone of this.zones) {
        if (this.activeRuns >= MAX_CONCURRENT_ZONE_RUNS) break;
        if (
          (this.nextRunAt.get(zone.id) ?? 0) > now ||
          this.monitor.isRunning(zone.id)
        ) {
          continue;
        }
        this.startRun(zone);
      }
      this.tickCount += 1;
      if (this.tickCount % 5 === 0) {
        await this.lifecycle.housekeeping(new Date());
      }
    } catch (error) {
      this.logger.error(`Vòng giám sát lỗi: ${(error as Error).message}`);
    } finally {
      this.ticking = false;
    }
  }

  private startRun(zone: MonitorZone): void {
    this.activeRuns += 1;
    // Đặt tạm để tick sau không chạy trùng trong lúc lượt này đang chạy
    this.nextRunAt.set(zone.id, Date.now() + 60_000);
    this.monitor
      .run(zone, 'schedule')
      .then((snapshot) => {
        this.nextRunAt.set(
          zone.id,
          Date.now() + this.monitor.nextDelayMs(zone, snapshot),
        );
      })
      .catch((error: Error) => {
        this.logger.error(`Phân tích vùng ${zone.code} lỗi: ${error.message}`);
        this.nextRunAt.set(zone.id, Date.now() + 30_000);
      })
      .finally(() => {
        this.activeRuns -= 1;
      });
  }

  private async refreshZones(): Promise<void> {
    if (Date.now() - this.zonesLoadedAt < ZONE_CACHE_TTL_MS) return;
    this.zones = await this.configRepository.findMonitoredZones();
    this.zonesLoadedAt = Date.now();
  }
}
