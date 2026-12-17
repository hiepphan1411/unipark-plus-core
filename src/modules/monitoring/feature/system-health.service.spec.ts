import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { DataSource } from 'typeorm';
import { MqttService } from '../../../mqtt/mqtt.service';
import { NotificationService } from '../../notification/feature/notification.service';
import { SystemService } from '../../system/feature/system/system.service';
import { SystemHealthService } from './system-health.service';

describe('SystemHealthService', () => {
  let service: SystemHealthService;
  let mqttConnected: boolean;
  let sendToRole: jest.Mock;
  let record: jest.Mock;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    mqttConnected = true;
    sendToRole = jest.fn().mockResolvedValue(1);
    record = jest.fn().mockResolvedValue(undefined);
    service = new SystemHealthService(
      {
        query: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
      } as unknown as DataSource,
      { ping: jest.fn().mockResolvedValue('PONG') } as unknown as Redis,
      {
        isConnected: () => mqttConnected,
        subscribe: jest.fn(),
      } as unknown as MqttService,
      { get: () => undefined } as unknown as ConfigService,
      { sendToRole } as unknown as NotificationService,
      {
        record,
        getLogsByContext: jest.fn().mockResolvedValue([]),
      } as unknown as SystemService,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  const mqttAlerts = () =>
    sendToRole.mock.calls.filter(
      ([params]) => params.data?.component === 'mqtt',
    );

  it('MQTT rớt một phút rồi có lại: không báo (chập chờn)', async () => {
    await service.check(true);
    mqttConnected = false;
    await service.check(true);
    mqttConnected = true;
    await service.check(true);
    expect(mqttAlerts()).toHaveLength(0);
  });

  it('MQTT rớt hai phút liền: push gấp cho admin; có lại thì báo hồi phục ngay', async () => {
    await service.check(true);
    mqttConnected = false;
    await service.check(true);
    await service.check(true);
    expect(mqttAlerts()).toHaveLength(1);
    expect(mqttAlerts()[0][0]).toMatchObject({
      role: 'admin',
      type: 'SYSTEM_HEALTH_ALERT',
      delivery: 'PUSH',
      data: { state: 'down', severity: 'urgent' },
    });

    mqttConnected = true;
    await service.check(true);
    expect(mqttAlerts()).toHaveLength(2);
    expect(mqttAlerts()[1][0]).toMatchObject({
      delivery: 'INBOX',
      data: { state: 'up' },
    });
    expect(record).toHaveBeenCalledTimes(2);
  });

  it('màn web gọi xem ngay: không gửi cảnh báo', async () => {
    mqttConnected = false;
    const snapshot = await service.check(false);
    expect(snapshot.overall).toBe('down');
    expect(sendToRole).not.toHaveBeenCalled();
  });
});
