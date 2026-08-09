import { Injectable } from '@nestjs/common';
import { MqttService } from '../../../mqtt/mqtt.service';
import { VEHICLE_CHECKIN_MODULE_NAME } from '../util/vehicle-checkin.constants';

@Injectable()
export class VehicleCheckinService {
  constructor(private readonly mqttService: MqttService) {}

  ping(): { status: string; module: string } {
    return { status: 'ok', module: VEHICLE_CHECKIN_MODULE_NAME };
  }

  // TODO: implement RFID/ALPR checkin-checkout flow driven by MQTT gate events
}
