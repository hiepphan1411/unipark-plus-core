import { randomUUID } from 'crypto';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { MqttService } from '../../../mqtt/mqtt.service';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { VehicleCheckinService } from './vehicle-checkin.service';
import { GateMonitorGateway } from './gate-monitor.gateway';
import { WalkInFlowService } from './walk-in-flow.service';
import { GateLaneLockRepository } from '../data-access/gate-lane-lock.repository';
import { PhoneTapService } from './phone-tap.service';
import { GateAuditService } from './gate-audit.service';
import { VEHICLE_CHECKIN_MQTT_TOPICS } from '../util/vehicle-checkin.constants';
import type { GateDirection } from '../dto/gate-monitor-event.dto';

interface BarrierStatusPayload {
  sessionId?: string;
  state?: string;
  timestamp?: string;
}

interface RfidScannedPayload {
  cardUid?: string;
  /** Có khi điện thoại Android (HCE) chạm đầu đọc: mã lượt chạm app xin lúc bấm "Bắt đầu chạm". */
  phoneToken?: string;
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
    // Báo màn giám sát barrier đã đóng (tô xong bước BARRIER của lượt vào/ra)
    private readonly gateMonitorGateway: GateMonitorGateway,
    private readonly walkInFlowService: WalkInFlowService,
    private readonly gateLaneLockRepository: GateLaneLockRepository,
    private readonly phoneTapService: PhoneTapService,
    private readonly gateAuditService: GateAuditService,
  ) {}

  // #region Đăng ký topic MQTT
  onModuleInit(): void {
    this.subscribeRfid(VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_RFID, 'entry');
    this.subscribeRfid(VEHICLE_CHECKIN_MQTT_TOPICS.EXIT_RFID, 'exit');

    this.subscribeBarrierStatus(
      VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_BARRIER_STATUS,
      'entry',
    );

    this.mqttService.subscribe(
      VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_WALKIN_BUTTON,
      () => this.walkInFlowService.handleButtonPressed('entry'),
    );
    this.mqttService.subscribe(
      VEHICLE_CHECKIN_MQTT_TOPICS.EXIT_WALKIN_BUTTON,
      () => this.walkInFlowService.handleButtonPressed('exit'),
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
  // #endregion

  // #region Quẹt thẻ
  /**
   * Đầu đọc RFID của một làn: thẻ thật chỉ có cardUid; điện thoại Android (HCE) có thêm
   * phoneToken - cardUid lúc đó là UID firmware đang chờ (HCE-...), không phải định danh người.
   */
  private subscribeRfid(topic: string, direction: GateDirection): void {
    const label = direction === 'entry' ? 'ENTRY' : 'EXIT';
    this.mqttService.subscribe(topic, (payload, meta) => {
      const { cardUid, phoneToken } = payload as RfidScannedPayload;
      if (!cardUid) {
        this.logger.warn(`[${label} RFID MQTT] Thieu cardUid, bo qua su kien`);
        return;
      }

      if (phoneToken) {
        // Không ghi mã lượt chạm ra log
        this.logger.log(
          `[${label} RFID MQTT] Dien thoai cham dau doc (${cardUid})`,
        );
        this.runLaneTurn(
          direction,
          cardUid,
          () =>
            this.phoneTapService.handleGateTap(direction, cardUid, phoneToken),
          () => this.phoneTapService.markBusy(direction, phoneToken),
        ).catch((error: Error) =>
          this.logger.error(
            `Loi xu ly luot dien thoai cong ${direction}: ${error.message}`,
          ),
        );
        return;
      }

      this.logger.log(
        `[${label} RFID MQTT] raw=${meta.raw}; parsed=${JSON.stringify(payload)}`,
      );
      this.runLaneTurn(direction, cardUid, () =>
        direction === 'entry'
          ? this.vehicleCheckinService.handleRfidScanned(cardUid)
          : this.vehicleCheckinService.handleExitRfidScanned(cardUid),
      ).catch((error: Error) =>
        this.logger.error(
          `Loi xu ly su kien quet the cong ${direction}: ${error.message}`,
        ),
      );
    });
  }

  /**
   * Mỗi làn một lượt một lúc - thẻ và điện thoại dùng chung khoá. Làn đang bận thì trả lượt này
   * về cho firmware (DENY) thay vì chạy song song hai luồng camera + AI giành một lệnh mở barrier.
   */
  private async runLaneTurn(
    direction: GateDirection,
    cardUid: string,
    handle: () => Promise<void>,
    onBusy?: () => Promise<void>,
  ): Promise<void> {
    const owner = `lane:${cardUid}:${randomUUID()}`;
    if (!(await this.gateLaneLockRepository.acquire(direction, owner))) {
      this.logger.warn(
        `[${direction.toUpperCase()} RFID] Lan dang xu ly luot khac - tra luot ${cardUid}`,
      );
      this.vehicleCheckinService.rejectBusyGate(direction, cardUid);
      await onBusy?.();
      return;
    }
    try {
      this.walkInFlowService.cancelIfActive(direction);
      await handle();
    } finally {
      await this.gateLaneLockRepository.release(direction, owner);
    }
  }
  // #endregion

  // #region Trạng thái barrier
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
   * giám sát để tô xong bước BARRIER. sessionId rỗng = barrier mở bằng nút khẩn cấp vật lý
   * (giữ 3 giây), không gắn với phiên nào - ghi vào nhật ký can thiệp cổng.
   */
  private async handleBarrierStatus(
    direction: GateDirection,
    payload: BarrierStatusPayload,
  ): Promise<void> {
    if (payload.state !== 'CLOSED') {
      return;
    }
    if (!payload.sessionId) {
      await this.gateAuditService.recordLocalBarrierOpen(direction);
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
  // #endregion
}
