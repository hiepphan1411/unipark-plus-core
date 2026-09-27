import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { MqttService } from '../../../mqtt/mqtt.service';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { VehicleCheckinService } from './vehicle-checkin.service';
import { GateMonitorGateway } from './gate-monitor.gateway';
import { VEHICLE_CHECKIN_MQTT_TOPICS } from '../util/vehicle-checkin.constants';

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

    this.mqttService.subscribe(
      VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_BARRIER_STATUS,
      (payload) => {
        this.handleEntryBarrierStatus(payload as BarrierStatusPayload).catch(
          (error: Error) =>
            this.logger.error(
              `Loi xu ly xac nhan dong barrier: ${error.message}`,
            ),
        );
      },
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

  private async handleEntryBarrierStatus(
    payload: BarrierStatusPayload,
  ): Promise<void> {
    if (payload.state !== 'CLOSED' || !payload.sessionId) {
      return;
    }

    const confirmedAt = payload.timestamp
      ? new Date(payload.timestamp)
      : new Date();

    await this.vehicleCheckinRepository.updateEntryConfirmedAt(
      payload.sessionId,
      confirmedAt,
    );
    this.logger.log(
      `Xac nhan da dong barrier cong vao cho session ${payload.sessionId}`,
    );
  }
}
