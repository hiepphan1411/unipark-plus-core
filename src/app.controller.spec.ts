import { Test, TestingModule } from '@nestjs/testing';
import { getConnectionToken } from '@nestjs/mongoose';
import { getDataSourceToken } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { REDIS_CLIENT } from './database/redis.module';
import { MqttService } from './mqtt/mqtt.service';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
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

    appController = app.get<AppController>(AppController);
  });

  describe('root', () => {
    it('should return "Hello World!"', () => {
      expect(appController.getHello()).toBe('Hello World!');
    });
  });

  describe('health', () => {
    it('should report ok when all dependencies are up', async () => {
      const result = await appController.getHealth();

      expect(result.status).toBe('ok');
      expect(result.info.postgres.status).toBe('up');
      expect(result.info.mongo.status).toBe('up');
      expect(result.info.redis.status).toBe('up');
      expect(result.info.mqtt.status).toBe('up');
    });
  });
});
