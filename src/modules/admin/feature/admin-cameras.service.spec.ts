import { ServiceUnavailableException } from '@nestjs/common';
import { AxiosError, type AxiosResponse } from 'axios';
import { of, throwError } from 'rxjs';
import { AdminCamerasService } from './admin-cameras.service';
import { CameraScanStatus } from '../dto/admin-cameras.dto';
import { AdminErrorMessage } from '../util/admin.constants';
import { CameraType } from '../../vehicle-checkin/util/vehicle-checkin.constants';
import type { CameraConfig } from '../../vehicle-checkin/data-access/camera-config.entity';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

const ACTOR = {} as RequestUser;

function camera(patch: Partial<CameraConfig>): CameraConfig {
  return {
    id: patch.cameraCode,
    type: CameraType.ENTRY_GATE,
    ipCamera: null,
    streamUrl: null,
    deviceName: null,
    ...patch,
  } as CameraConfig;
}

describe('AdminCamerasService.scan', () => {
  const save = jest.fn((c: CameraConfig) => Promise.resolve(c));
  const get = jest.fn();
  const log = jest.fn();

  function build(cameras: CameraConfig[], proxy: string | undefined) {
    return new AdminCamerasService(
      { findAll: () => Promise.resolve(cameras), save } as never,
      { get } as never,
      { log } as never,
      { get: () => proxy } as never,
    );
  }

  const devices = [
    { name: 'esp32-E4A8F0', ip: '192.168.137.174', mac: 'x' },
    { name: 'esp32-E4CCF0', ip: '192.168.137.128', mac: 'y' },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    get.mockReturnValue(of({ data: { hotspotOn: true, devices } }));
  });

  it('thay IP theo tên thiết bị, giữ path và bỏ qua camera chưa khai tên', async () => {
    const entry = camera({
      cameraCode: 'IN',
      deviceName: 'ESP32-e4a8f0',
      ipCamera: 'http://192.168.43.5/capture?flash=1',
    });
    const surveillance = camera({
      cameraCode: 'GS',
      type: CameraType.SURVEILLANCE,
      deviceName: 'esp32-E4CCF0',
    });
    const manual = camera({ cameraCode: 'TAY', ipCamera: 'http://10.0.0.9/a' });

    const result = await build(
      [entry, surveillance, manual],
      'https://x.dev/cam/',
    ).scan(ACTOR);

    expect(get).toHaveBeenCalledWith(
      'https://x.dev/cam/devices',
      expect.anything(),
    );
    expect(entry.ipCamera).toBe('http://192.168.137.174/capture?flash=1');
    expect(entry.streamUrl).toBeNull();
    expect(surveillance.ipCamera).toBe('http://192.168.137.128/capture');
    expect(surveillance.streamUrl).toBe('http://192.168.137.128:81/stream');
    expect(manual.ipCamera).toBe('http://10.0.0.9/a');
    expect(result.cameras.map((c) => c.status)).toEqual([
      CameraScanStatus.UPDATED,
      CameraScanStatus.UPDATED,
    ]);
  });

  it('không ghi DB khi IP không đổi hoặc không thấy thiết bị', async () => {
    const same = camera({
      cameraCode: 'IN',
      deviceName: 'esp32-E4A8F0',
      ipCamera: 'http://192.168.137.174/capture',
    });
    const missing = camera({
      cameraCode: 'OUT',
      deviceName: 'esp32-C170E0',
      ipCamera: 'http://192.168.43.7/capture',
    });

    const result = await build([same, missing], 'https://x.dev/cam').scan(
      ACTOR,
    );

    expect(result.cameras.map((c) => c.status)).toEqual([
      CameraScanStatus.UNCHANGED,
      CameraScanStatus.NOT_FOUND,
    ]);
    expect(missing.ipCamera).toBe('http://192.168.43.7/capture');
    expect(save).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('báo rõ gateway bản cũ và hotspot đang tắt', async () => {
    const service = build([], 'https://x.dev/cam');
    get.mockReturnValueOnce(
      throwError(
        () =>
          new AxiosError('400', undefined, undefined, undefined, {
            status: 400,
          } as AxiosResponse),
      ),
    );
    await expect(service.scan(ACTOR)).rejects.toThrow(
      AdminErrorMessage.CAMERA_SCAN_GATEWAY_OUTDATED,
    );

    get.mockReturnValueOnce(of({ data: { hotspotOn: false, devices: [] } }));
    await expect(service.scan(ACTOR)).rejects.toThrow(
      new ServiceUnavailableException(
        AdminErrorMessage.CAMERA_SCAN_HOTSPOT_OFF,
      ),
    );
  });
});
