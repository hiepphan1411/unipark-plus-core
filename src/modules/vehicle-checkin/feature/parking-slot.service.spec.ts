import { MqttService } from '../../../mqtt/mqtt.service';
import { SystemSettingsService } from '../../system/feature/settings/system-settings.service';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { GateMonitorGateway } from './gate-monitor.gateway';
import { ParkingSlotService } from './parking-slot.service';

describe('ParkingSlotService', () => {
  let service: ParkingSlotService;
  let repository: jest.Mocked<
    Pick<VehicleCheckinRepository, 'countVehiclesInLot'>
  >;
  let settingsService: jest.Mocked<Pick<SystemSettingsService, 'getNumber'>>;
  let mqttService: jest.Mocked<Pick<MqttService, 'publish'>>;
  let gateMonitorGateway: jest.Mocked<
    Pick<GateMonitorGateway, 'broadcastSlots'>
  >;

  beforeEach(() => {
    repository = { countVehiclesInLot: jest.fn().mockResolvedValue(2) };
    settingsService = { getNumber: jest.fn().mockResolvedValue(5) };
    mqttService = { publish: jest.fn() };
    gateMonitorGateway = { broadcastSlots: jest.fn() };

    service = new ParkingSlotService(
      repository as unknown as VehicleCheckinRepository,
      settingsService as unknown as SystemSettingsService,
      mqttService as unknown as MqttService,
      gateMonitorGateway as unknown as GateMonitorGateway,
    );
  });

  it('chỗ trống = sức chứa cấu hình - xe còn trong bãi', async () => {
    await expect(service.getStatus()).resolves.toEqual({
      totalSlots: 5,
      occupiedSlots: 2,
      availableSlots: 3,
    });
    expect(settingsService.getNumber).toHaveBeenCalledWith(
      'parking.totalSlots',
    );
  });

  it('xe trong bãi vượt sức chứa (vừa giảm cấu hình): chỗ trống không âm', async () => {
    repository.countVehiclesInLot.mockResolvedValue(7);
    await expect(service.getStatus()).resolves.toMatchObject({
      availableSlots: 0,
    });
  });

  it('publish: gửi MQTT retained cho ESP32 và WebSocket cho màn giám sát', async () => {
    await service.publish();

    expect(mqttService.publish).toHaveBeenCalledWith(
      'unipark/parking/slots',
      { totalSlots: 5, occupiedSlots: 2, availableSlots: 3 },
      { retain: true },
    );
    expect(gateMonitorGateway.broadcastSlots).toHaveBeenCalledWith(
      expect.objectContaining({ availableSlots: 3 }),
    );
  });

  it('lỗi DB: nuốt lỗi, không ném ra làm hỏng lượt vào/ra', async () => {
    repository.countVehiclesInLot.mockRejectedValue(new Error('DB down'));
    await expect(service.publish()).resolves.toBeUndefined();
    expect(mqttService.publish).not.toHaveBeenCalled();
  });
});
