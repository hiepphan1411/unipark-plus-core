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

  publish(topic: string, payload: unknown): void {
    // TODO: implement real publish logic per device protocol (RFID/camera/barrier)
    this.client?.publish(topic, JSON.stringify(payload));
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
