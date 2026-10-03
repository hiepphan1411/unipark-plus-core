import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { MqttService } from '../../../mqtt/mqtt.service';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { VehicleCheckinService } from './vehicle-checkin.service';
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
  requestId?: string;
}

@Injectable()
export class GateEventListenerService implements OnModuleInit {
  private readonly logger = new Logger(GateEventListenerService.name);

  constructor(
    private readonly mqttService: MqttService,
    private readonly vehicleCheckinRepository: VehicleCheckinRepository,
    private readonly vehicleCheckinService: VehicleCheckinService,
  ) {}

  onModuleInit(): void {
    this.mqttService.subscribe(
      VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_RFID,
      (payload, meta) => {
        this.logger.log(
          `[ENTRY RFID MQTT] raw=${meta.raw}; parsed=${JSON.stringify(payload)}`,
        );
        const cardUid = (payload as RfidScannedPayload).cardUid;
        if (!cardUid) {
          this.logger.warn('[ENTRY RFID MQTT] Thieu cardUid, bo qua su kien');
          return;
        }
        this.logger.log(`[ENTRY RFID MQTT] cardUid=${cardUid}`);
        this.vehicleCheckinService
          .handleRfidScanned(cardUid)
          .catch((error: Error) =>
            this.logger.error(`Loi xu ly su kien quet the: ${error.message}`),
          );
      },
    );

    this.mqttService.subscribe(
      VEHICLE_CHECKIN_MQTT_TOPICS.EXIT_RFID,
      (payload, meta) => {
        this.logger.log(
          `[EXIT RFID MQTT] raw=${meta.raw}; parsed=${JSON.stringify(payload)}`,
        );
        const cardUid = (payload as RfidScannedPayload).cardUid;
        if (!cardUid) {
          this.logger.warn('[EXIT RFID MQTT] Thieu cardUid, bo qua su kien');
          return;
        }
        this.logger.log(`[EXIT RFID MQTT] cardUid=${cardUid}`);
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
          `[MANUAL OVERRIDE IGNORED] Topic cu duoc nhan tu cong ${gate ?? '?'} (${reason ?? 'khong ro ly do'}). Emergency button hien dung topic entry/exit emergency-scan.`,
        );
      },
    );

    this.mqttService.subscribe(
      VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_EMERGENCY_SCAN,
      (payload, meta) => {
        const { requestId, reason } = payload as ManualOverridePayload;
        this.logger.log(
          `[ENTRY EMERGENCY SCAN MQTT] raw=${meta.raw}; parsed=${JSON.stringify(payload)}`,
        );
        this.logger.warn(
          `[ENTRY EMERGENCY SCAN] Nut emergency cong vao duoc bam (${reason ?? 'khong ro ly do'}, requestId=${requestId ?? '-'})`,
        );
        this.vehicleCheckinService
          .handleEntryEmergencyScan(requestId)
          .catch((error: Error) =>
            this.logger.error(
              `Loi xu ly emergency scan cong vao: ${error.message}`,
            ),
          );
      },
    );

    this.mqttService.subscribe(
      VEHICLE_CHECKIN_MQTT_TOPICS.EXIT_EMERGENCY_SCAN,
      (payload, meta) => {
        const { requestId, reason } = payload as ManualOverridePayload;
        this.logger.log(
          `[EXIT EMERGENCY SCAN MQTT] raw=${meta.raw}; parsed=${JSON.stringify(payload)}`,
        );
        this.logger.warn(
          `[EXIT EMERGENCY SCAN] Nut emergency cong ra duoc bam (${reason ?? 'khong ro ly do'}, requestId=${requestId ?? '-'})`,
        );
        this.vehicleCheckinService
          .handleExitEmergencyScan(requestId)
          .catch((error: Error) =>
            this.logger.error(
              `Loi xu ly emergency scan cong ra: ${error.message}`,
            ),
          );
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
