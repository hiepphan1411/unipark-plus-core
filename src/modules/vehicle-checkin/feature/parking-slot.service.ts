import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { MqttService } from '../../../mqtt/mqtt.service';
import { SystemSettingsService } from '../../system/feature/settings/system-settings.service';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { ParkingSlotStatusDto } from '../dto/parking-slot.dto';
import { VEHICLE_CHECKIN_MQTT_TOPICS } from '../util/vehicle-checkin.constants';
import { GateMonitorGateway } from './gate-monitor.gateway';

// Phát lại định kỳ để mọi nơi tự khớp lại: Admin đổi parking.totalSlots (không báo sang module
// này), DB bị sửa tay, hoặc broker công khai làm rơi bản tin retained.
const REPUBLISH_INTERVAL_MS = 30_000;

/**
 * Số chỗ trống của bãi - BE là nguồn chuẩn duy nhất. Mỗi lần phiên gửi xe mở/đóng thì đẩy
 * ngay số mới ra ESP32 (MQTT retained) và màn giám sát cổng (WebSocket), thay vì để firmware tự
 * cộng trừ (lệch ngay khi ESP32 khởi động lại hoặc xe vào/ra bằng đường khác).
 */
@Injectable()
export class ParkingSlotService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ParkingSlotService.name);

  constructor(
    private readonly repository: VehicleCheckinRepository,
    private readonly settingsService: SystemSettingsService,
    private readonly mqttService: MqttService,
    private readonly gateMonitorGateway: GateMonitorGateway,
  ) {}

  async getStatus(): Promise<ParkingSlotStatusDto> {
    const [totalSlots, occupiedSlots] = await Promise.all([
      this.settingsService.getNumber('parking.totalSlots'),
      this.repository.countVehiclesInLot(),
    ]);
    return {
      totalSlots,
      occupiedSlots,
      availableSlots: Math.max(0, totalSlots - occupiedSlots),
    };
  }

  /** Không ném lỗi: đẩy số chỗ chỉ là phụ, không được làm hỏng lượt vào/ra vừa lưu xong. */
  async publish(): Promise<void> {
    try {
      const status = await this.getStatus();
      this.mqttService.publish(
        VEHICLE_CHECKIN_MQTT_TOPICS.PARKING_SLOTS,
        status,
        {
          retain: true,
        },
      );
      this.gateMonitorGateway.broadcastSlots(status);
    } catch (error) {
      this.logger.error(
        `Khong day duoc so cho trong: ${(error as Error).message}`,
      );
    }
  }

  onApplicationBootstrap(): void {
    void this.publish();
  }

  @Interval('parking-slots-republish', REPUBLISH_INTERVAL_MS)
  republish(): Promise<void> {
    return this.publish();
  }
}
