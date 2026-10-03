import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { MqttService } from '../../../mqtt/mqtt.service';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { VehicleCheckinService } from './vehicle-checkin.service';
import { GateMonitorGateway } from './gate-monitor.gateway';
import { VEHICLE_CHECKIN_MQTT_TOPICS } from '../util/vehicle-checkin.constants';
import type { GateDirection } from '../dto/gate-monitor-event.dto';

interface BarrierStatusPayload {
  sessionId?: string;
  state?: string;
  timestamp?: string;
}

interface RfidScannedPayload {
  cardUid?: string;
}

interface ManualOverridePayload {
  gate?: string;
  reason?: string;
}

@Injectable()
export class GateEventListenerService implements OnModuleInit {
  private readonly logger = new Logger(GateEventListenerService.name);

  constructor(
    private readonly mqttService: MqttService,
    private readonly vehicleCheckinRepository: VehicleCheckinRepository,
    private readonly vehicleCheckinService: VehicleCheckinService,
    private readonly gateMonitorGateway: GateMonitorGateway,
  ) {}

  onModuleInit(): void {
    this.mqttService.subscribe(
      VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_RFID,
      (payload) => {
        const cardUid = (payload as RfidScannedPayload).cardUid;
        if (!cardUid) return;
        this.vehicleCheckinService
          .handleRfidScanned(cardUid)
          .catch((error: Error) =>
            this.logger.error(`Loi xu ly su kien quet the: ${error.message}`),
          );
      },
    );

    this.mqttService.subscribe(
      VEHICLE_CHECKIN_MQTT_TOPICS.EXIT_RFID,
      (payload) => {
        const cardUid = (payload as RfidScannedPayload).cardUid;
        if (!cardUid) return;
        this.vehicleCheckinService
          .handleExitRfidScanned(cardUid)
          .catch((error: Error) =>
            this.logger.error(
              `Loi xu ly su kien quet the luc ra: ${error.message}`,
            ),
          );
      },
    );

    this.subscribeBarrierStatus(
      VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_BARRIER_STATUS,
      'entry',
    );
    this.subscribeBarrierStatus(
      VEHICLE_CHECKIN_MQTT_TOPICS.EXIT_BARRIER_STATUS,
      'exit',
    );

    this.mqttService.subscribe(
      VEHICLE_CHECKIN_MQTT_TOPICS.ALERT_MANUAL_OVERRIDE,
      (payload) => {
        const { gate, reason } = payload as ManualOverridePayload;
        this.logger.warn(
          `[MANUAL OVERRIDE] Nut khan cap cong ${gate ?? '?'} duoc bam (${reason ?? 'khong ro ly do'})`,
        );
        this.gateMonitorGateway.broadcastManualOverridePressed({
          gate: gate ?? 'entry',
          reason: reason ?? null,
        });
      },
    );
  }

  private subscribeBarrierStatus(
    topic: string,
    direction: GateDirection,
  ): void {
    this.mqttService.subscribe(topic, (payload) => {
      this.handleBarrierStatus(
        direction,
        payload as BarrierStatusPayload,
      ).catch((error: Error) =>
        this.logger.error(
          `Loi xu ly xac nhan dong barrier cong ${direction}: ${error.message}`,
        ),
      );
    });
  }

  /**
   * Firmware chỉ báo CLOSED sau khi HC-SR04 xác nhận xe đã qua hết - ghi lại mốc đó và báo màn
   * giám sát để tô xong bước BARRIER. sessionId rỗng = barrier mở bằng nút khẩn cấp vật lý,
   * không gắn với phiên nào nên bỏ qua.
   */
  private async handleBarrierStatus(
    direction: GateDirection,
    payload: BarrierStatusPayload,
  ): Promise<void> {
    if (payload.state !== 'CLOSED' || !payload.sessionId) {
      return;
    }

    const confirmedAt = payload.timestamp
      ? new Date(payload.timestamp)
      : new Date();

    if (direction === 'entry') {
      await this.vehicleCheckinRepository.updateEntryConfirmedAt(
        payload.sessionId,
        confirmedAt,
      );
    } else {
      await this.vehicleCheckinRepository.updateExitConfirmedAt(
        payload.sessionId,
        confirmedAt,
      );
    }
    this.gateMonitorGateway.broadcastBarrierClosed({
      direction,
      sessionId: payload.sessionId,
      closedAt: confirmedAt.toISOString(),
    });
    this.logger.log(
      `Xac nhan da dong barrier cong ${direction} cho session ${payload.sessionId}`,
    );
  }
}
