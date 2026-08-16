import { Injectable, Logger } from '@nestjs/common';
import { MqttService } from '../../../mqtt/mqtt.service';
import { VEHICLE_CHECKIN_MODULE_NAME } from '../util/vehicle-checkin.constants';

@Injectable()
export class VehicleCheckinService {
  private readonly logger = new Logger(VehicleCheckinService.name);

  constructor(private readonly mqttService: MqttService) {}

  ping(): { status: string; module: string } {
    return { status: 'ok', module: VEHICLE_CHECKIN_MODULE_NAME };
  }

  async handleGateEvent(payload: {
    gateId: string;
    eventType: string;
    cardUid: string;
    licensePlate: string;
    timestamp: string;
  }) {
    this.logger.log(
      `Gate Event received (${payload.eventType}): Card [${payload.cardUid}] - Plate [${payload.licensePlate}]`,
    );

    // Đẩy event tới MQTT Broker
    const topic = `unipark/gate/${payload.eventType?.toLowerCase()}/event`;
    this.mqttService.publish(topic, payload);

    const now = new Date();
    const isCheckin = payload.eventType === 'CHECK_IN';

    return {
      success: true,
      message: `Xử lý thành công sự kiện ${isCheckin ? 'VÀO CỔNG' : 'RA CỔNG'} qua MQTT`,
      session: {
        cardUid: payload.cardUid,
        licensePlateCaptured: payload.licensePlate,
        registeredPlate: payload.licensePlate,
        customerName:
          payload.cardUid === 'RFID_ADMIN_01'
            ? 'Master Admin'
            : payload.cardUid === 'RFID_STD_102'
            ? 'Nguyễn Văn An'
            : 'Khách vãng lai',
        userRole:
          payload.cardUid === 'RFID_ADMIN_01'
            ? 'Bảo vệ'
            : payload.cardUid === 'RFID_STD_102'
            ? 'Sinh viên'
            : 'Khách',
        diemUyTin: payload.cardUid === 'RFID_ADMIN_01' ? 100 : 95,
        checkinTime:
          now.toLocaleTimeString('vi-VN') +
          ' - ' +
          now.toLocaleDateString('vi-VN'),
        checkoutTime: isCheckin
          ? undefined
          : now.toLocaleTimeString('vi-VN') +
            ' - ' +
            now.toLocaleDateString('vi-VN'),
        durationFormatted: isCheckin ? undefined : '1 giờ 30 phút',
        feeAmount: isCheckin ? 0 : 3000,
        paymentStatus: 'Đã thanh toán',
        barrierAction: 'OPEN',
        plateMatched: true,
      },
    };
  }
}
