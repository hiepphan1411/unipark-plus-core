import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import mqtt, { MqttClient } from 'mqtt';

interface MqttMessageMeta {
  topic: string;
  raw: string;
}

type MqttHandler = (payload: unknown, meta: MqttMessageMeta) => void;

@Injectable()
export class MqttService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MqttService.name);
  private client: MqttClient | undefined;
  private readonly handlersByTopic = new Map<string, Set<MqttHandler>>();
  private readonly subscribedTopics = new Set<string>();

  constructor(private readonly configService: ConfigService) {}

  onModuleInit(): void {
    const brokerUrl = this.configService.getOrThrow<string>('MQTT_BROKER_URL');
    this.client = mqtt.connect(brokerUrl);

    this.client.on('connect', () => {
      this.logger.log('MQTT connected');
      this.subscribedTopics.clear();
      this.subscribeRegisteredTopics();
    });
    this.client.on('reconnect', () => {
      this.logger.warn('MQTT reconnecting');
      this.subscribedTopics.clear();
    });
    this.client.on('close', () => {
      this.logger.warn('MQTT disconnected');
      this.subscribedTopics.clear();
    });
    this.client.on('error', (err) =>
      this.logger.error(`MQTT error: ${err.message}`),
    );
    this.client.on('message', (receivedTopic, message) => {
      this.dispatchMessage(receivedTopic, message);
    });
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
    const serialized = JSON.stringify(payload);
    if (!this.client?.connected) {
      this.logger.warn(
        `MQTT publish skipped because client is disconnected: ${topic}`,
      );
      return;
    }
    this.client.publish(
      topic,
      serialized,
      { retain: options.retain ?? false },
      (error) => {
        if (error) {
          this.logger.error(`MQTT publish failed: ${topic} (${error.message})`);
          return;
        }
        this.logger.log(`MQTT published: ${topic}`);
      },
    );
  }

  subscribe(topic: string, handler: MqttHandler): void {
    const handlers = this.handlersByTopic.get(topic) ?? new Set<MqttHandler>();
    handlers.add(handler);
    this.handlersByTopic.set(topic, handlers);
    this.subscribeTopic(topic);
  }

  private subscribeRegisteredTopics(): void {
    for (const topic of this.handlersByTopic.keys()) {
      this.subscribeTopic(topic);
    }
  }

  private subscribeTopic(topic: string): void {
    if (!this.client) {
      this.logger.warn(`MQTT subscribe queued before client init: ${topic}`);
      return;
    }

    if (this.subscribedTopics.has(topic)) {
      return;
    }

    if (!this.client.connected) {
      this.logger.warn(`MQTT subscribe pending until connect: ${topic}`);
      return;
    }

    this.client.subscribe(topic, (error) => {
      if (error) {
        this.logger.error(`MQTT subscribe failed: ${topic} (${error.message})`);
        return;
      }
      this.subscribedTopics.add(topic);
      this.logger.log(`MQTT subscribed: ${topic}`);
    });
  }

  private dispatchMessage(receivedTopic: string, message: Buffer): void {
    const handlers = this.handlersByTopic.get(receivedTopic);
    if (!handlers?.size) {
      return;
    }

    const raw = message.toString();
    this.logger.log(`MQTT message received: ${receivedTopic} -> ${raw}`);

    let payload: unknown;
    try {
      payload = JSON.parse(raw) as unknown;
    } catch (error) {
      this.logger.error(
        `MQTT payload JSON parse failed: ${receivedTopic} (${(error as Error).message})`,
      );
      return;
    }

    for (const handler of handlers) {
      try {
        handler(payload, { topic: receivedTopic, raw });
      } catch (error) {
        this.logger.error(
          `MQTT handler failed for ${receivedTopic}: ${(error as Error).message}`,
        );
      }
    }
  }
}
