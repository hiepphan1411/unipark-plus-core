import { Inject, Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { InjectDataSource } from '@nestjs/typeorm';
import { Connection, ConnectionStates } from 'mongoose';
import { DataSource } from 'typeorm';
import Redis from 'ioredis';
import { REDIS_CLIENT } from './database/redis.module';
import { MqttService } from './mqtt/mqtt.service';

export type ComponentStatus = 'up' | 'down';

export interface HealthStatus {
  status: 'ok' | 'error';
  info: {
    postgres: { status: ComponentStatus };
    mongo: { status: ComponentStatus };
    redis: { status: ComponentStatus };
    mqtt: { status: ComponentStatus };
  };
}

@Injectable()
export class AppService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectConnection() private readonly mongoConnection: Connection,
    @Inject(REDIS_CLIENT) private readonly redisClient: Redis,
    private readonly mqttService: MqttService,
  ) {}

  getHello(): string {
    return 'Hello World!';
  }

  async getHealth(): Promise<HealthStatus> {
    const [postgresUp, mongoUp, redisUp] = await Promise.all([
      this.isPostgresUp(),
      Promise.resolve(this.isMongoUp()),
      this.isRedisUp(),
    ]);
    const mqttUp = this.mqttService.isConnected();

    const info: HealthStatus['info'] = {
      postgres: { status: postgresUp ? 'up' : 'down' },
      mongo: { status: mongoUp ? 'up' : 'down' },
      redis: { status: redisUp ? 'up' : 'down' },
      mqtt: { status: mqttUp ? 'up' : 'down' },
    };

    const allUp = postgresUp && mongoUp && redisUp && mqttUp;

    return { status: allUp ? 'ok' : 'error', info };
  }

  private async isPostgresUp(): Promise<boolean> {
    try {
      if (!this.dataSource.isInitialized) {
        return false;
      }
      await this.dataSource.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  private isMongoUp(): boolean {
    return this.mongoConnection.readyState === ConnectionStates.connected;
  }

  private async isRedisUp(): Promise<boolean> {
    try {
      const pong = await this.redisClient.ping();
      return pong === 'PONG';
    } catch {
      return false;
    }
  }
}
