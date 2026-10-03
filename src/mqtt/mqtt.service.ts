import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import mqtt, { MqttClient } from 'mqtt';

@Injectable()
export class MqttService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MqttService.name);
  private client: MqttClient | undefined;

  constructor(private readonly configService: ConfigService) {}

  onModuleInit(): void {
    const brokerUrl = this.configService.getOrThrow<string>('MQTT_BROKER_URL');
    this.client = mqtt.connect(brokerUrl);

    this.client.on('connect', () => this.logger.log('MQTT connected'));
    this.client.on('reconnect', () => this.logger.warn('MQTT reconnecting'));
    this.client.on('close', () => this.logger.warn('MQTT disconnected'));
    this.client.on('error', (err) =>
      this.logger.error(`MQTT error: ${err.message}`),
    );
  }

  onModuleDestroy(): void {
    this.client?.end();
  }

  isConnected(): boolean {
    return this.client?.connected ?? false;
  }

  /**
   * retain = broker giữ lại bản tin cuối của topic - thiết bị subscribe sau (vd ESP32 vừa khởi
   * động lại) nhận được ngay trạng thái hiện tại thay vì chờ lần publish kế tiếp.
   */
  publish(
    topic: string,
    payload: unknown,
    options: { retain?: boolean } = {},
  ): void {
    this.client?.publish(topic, JSON.stringify(payload), {
      retain: options.retain ?? false,
    });
  }

  subscribe(topic: string, handler: (payload: unknown) => void): void {
    // TODO: implement real subscribe/dispatch logic per device protocol
    this.client?.subscribe(topic);
    this.client?.on('message', (receivedTopic, message) => {
      if (receivedTopic === topic) {
        handler(JSON.parse(message.toString()) as unknown);
      }
    });
  }
}
