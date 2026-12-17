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

interface SubscribeOptions {
  /** Không ghi log mỗi bản tin - dùng cho topic gửi dày (heartbeat, chuyển động camera) */
  quiet?: boolean;
  /** Bản tin là chữ thường, không phải JSON (vd LWT "online"/"offline") - handler nhận chuỗi */
  plainText?: boolean;
}

/** So topic thật với mẫu có wildcard MQTT: `+` khớp 1 tầng, `#` khớp mọi tầng còn lại. */
export function mqttTopicMatches(pattern: string, topic: string): boolean {
  const patternLevels = pattern.split('/');
  const topicLevels = topic.split('/');
  for (let i = 0; i < patternLevels.length; i++) {
    if (patternLevels[i] === '#') return true;
    if (i >= topicLevels.length) return false;
    if (patternLevels[i] !== '+' && patternLevels[i] !== topicLevels[i]) {
      return false;
    }
  }
  return patternLevels.length === topicLevels.length;
}

@Injectable()
export class MqttService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MqttService.name);
  private client: MqttClient | undefined;
  private readonly handlersByTopic = new Map<string, Set<MqttHandler>>();
  private readonly subscribedTopics = new Set<string>();
  private readonly quietTopics = new Set<string>();
  private readonly plainTextTopics = new Set<string>();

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
   *
   * Cố ý dùng QoS 0 và bỏ hẳn tin khi đang mất kết nối (không xếp hàng, không gửi lại): firmware
   * nhận lệnh OPEN cả khi cổng đang RẢNH, nên lệnh OPEN đến trễ (QoS 1 được mqtt.js gửi lại sau khi
   * kết nối lại) có thể mở barrier cho xe khác - mất lệnh an toàn hơn lệnh đến muộn. Lệnh bị mất
   * thì người dùng chạm lại và backend gửi lại đúng lệnh của phiên đó (resendLostBarrierCommand).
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
      { qos: 0, retain: options.retain ?? false },
      (error) => {
        if (error) {
          this.logger.error(`MQTT publish failed: ${topic} (${error.message})`);
          return;
        }
        this.logger.log(`MQTT published: ${topic}`);
      },
    );
  }

  subscribe(
    topic: string,
    handler: MqttHandler,
    options: SubscribeOptions = {},
  ): void {
    if (options.quiet) this.quietTopics.add(topic);
    if (options.plainText) this.plainTextTopics.add(topic);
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

  private collectHandlers(receivedTopic: string): MqttHandler[] {
    const handlers = [...(this.handlersByTopic.get(receivedTopic) ?? [])];
    for (const [pattern, set] of this.handlersByTopic) {
      if (
        pattern !== receivedTopic &&
        /[+#]/.test(pattern) &&
        mqttTopicMatches(pattern, receivedTopic)
      ) {
        handlers.push(...set);
      }
    }
    return handlers;
  }

  private isQuiet(receivedTopic: string): boolean {
    for (const pattern of this.quietTopics) {
      if (mqttTopicMatches(pattern, receivedTopic)) return true;
    }
    return false;
  }

  private dispatchMessage(receivedTopic: string, message: Buffer): void {
    const handlers = this.collectHandlers(receivedTopic);
    if (!handlers.length) {
      return;
    }

    const raw = message.toString();
    if (!this.isQuiet(receivedTopic)) {
      this.logger.log(`MQTT message received: ${receivedTopic} -> ${raw}`);
    }

    let payload: unknown = raw;
    try {
      if (!this.plainTextTopics.has(receivedTopic)) {
        payload = JSON.parse(raw) as unknown;
      }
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
