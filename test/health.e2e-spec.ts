import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getConnectionToken } from '@nestjs/mongoose';
import { getDataSourceToken } from '@nestjs/typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppController } from '../src/app.controller';
import { AppService } from '../src/app.service';
import { REDIS_CLIENT } from '../src/database/redis.module';
import { MqttService } from '../src/mqtt/mqtt.service';

interface HealthResponseBody {
  status: string;
  info: {
    postgres: { status: string };
    mongo: { status: string };
    redis: { status: string };
    mqtt: { status: string };
  };
}

describe('Health (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        AppService,
        {
          provide: getDataSourceToken(),
          useValue: {
            isInitialized: true,
            query: jest.fn().mockResolvedValue([{ result: 1 }]),
          },
        },
        {
          provide: getConnectionToken(),
          useValue: { readyState: 1 },
        },
        {
          provide: REDIS_CLIENT,
          useValue: { ping: jest.fn().mockResolvedValue('PONG') },
        },
        {
          provide: MqttService,
          useValue: { isConnected: jest.fn().mockReturnValue(true) },
        },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('/health (GET)', () => {
    return request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect((res) => {
        const body = res.body as HealthResponseBody;
        expect(body.status).toBe('ok');
        expect(body.info.postgres.status).toBe('up');
        expect(body.info.mongo.status).toBe('up');
        expect(body.info.redis.status).toBe('up');
        expect(body.info.mqtt.status).toBe('up');
      });
  });
});
