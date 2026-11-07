import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { parseRuntimePolicy } from '../../system/util/runtime-parameter.policy';
import { ADMIN_POLICY } from '../../admin/util/admin-parameters.policy';

const configuredValues = new Map<string, string>();
const parameters = {
  readPolicy: jest.fn(async () =>
    parseRuntimePolicy(ADMIN_POLICY, configuredValues),
  ),
} as unknown as SystemParametersService;

import { BadRequestException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager } from 'typeorm';
import { AdminUsersService } from './admin-users.service';
import { AdminRfidService } from './admin-rfid.service';
import { AdminPackagesService } from './admin-packages.service';
import { AdminCamerasService } from './admin-cameras.service';
import { AdminAuditService } from './admin-audit.service';
import { AdminUserRepository } from '../data-access/admin-user.repository';
import { AdminRfidRepository } from '../data-access/admin-rfid.repository';
import { AdminPackageRepository } from '../data-access/admin-package.repository';
import { AdminCameraRepository } from '../data-access/admin-camera.repository';
import { User } from '../../auth/data-access/user.entity';
import { UserRole, UserStatus } from '../../auth/util/auth.constants';
import { AuthService } from '../../auth/feature/auth.service';
import { TokenService } from '../../auth/feature/token.service';
import { SystemSettingsService } from '../../system/feature/settings/system-settings.service';
import { RfidCard } from '../../vehicle-checkin/data-access/rfid-card.entity';
import { CameraConfig } from '../../vehicle-checkin/data-access/camera-config.entity';
import { CameraType } from '../../vehicle-checkin/util/vehicle-checkin.constants';
import { ServicePackage } from '../../payment/data-access/service-package.entity';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import type { HttpService } from '@nestjs/axios';

const admin: RequestUser = { userId: 1, role: UserRole.ADMIN, tokenVersion: 0 };
const audit = {
  log: jest.fn().mockResolvedValue(undefined),
} as unknown as AdminAuditService;
const user = (overrides: Partial<User>) =>
  Object.assign(new User(), {
    id: 7,
    email: 'a@b.c',
    fullName: 'A',
    status: UserStatus.ACTIVE,
    role: UserRole.STUDENT,
    ...overrides,
  });

describe('AdminUsersService', () => {
  const repository = {
    findById: jest.fn().mockResolvedValue(user({})),
    existsByEmail: jest.fn().mockResolvedValue(true),
  };
  const service = new AdminUsersService(
    repository as unknown as AdminUserRepository,
    { updateUserStatus: jest.fn() } as unknown as AuthService,
    { invalidateAllSessions: jest.fn() } as unknown as TokenService,
    {
      getNumber: jest.fn().mockResolvedValue(100),
    } as unknown as SystemSettingsService,
    { get: jest.fn().mockReturnValue(4) } as unknown as ConfigService,
    audit,
    parameters,
  );

  it('không cho tự khóa chính mình', async () => {
    await expect(
      service.setLocked(admin.userId, true, admin),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('email đã tồn tại -> 409', async () => {
    await expect(
      service.create(
        {
          email: 'A@B.C',
          fullName: 'X',
          password: '@Matkhau1',
          role: UserRole.STUDENT,
        },
        admin,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('AdminRfidService', () => {
  let lockedCard: RfidCard | null;
  const repository = {
    lockByUid: jest.fn(() => Promise.resolve(lockedCard)),
    saveCard: jest.fn((_m: EntityManager, c: RfidCard) => Promise.resolve(c)),
    addHistory: jest.fn().mockResolvedValue(undefined),
  };
  const users = {
    findById: jest.fn((id: number) => Promise.resolve(user({ id }))),
  };
  const dataSource = {
    transaction: (work: (m: EntityManager) => Promise<unknown>) =>
      work({} as EntityManager),
  };
  const service = new AdminRfidService(
    dataSource as unknown as DataSource,
    repository as unknown as AdminRfidRepository,
    users as unknown as AdminUserRepository,
    audit,
  );

  beforeEach(() => jest.clearAllMocks());

  it('thẻ đang thuộc người khác -> 409 kèm chủ hiện tại, không gán đè', async () => {
    lockedCard = Object.assign(new RfidCard(), {
      cardUid: 'A1',
      userId: 9,
      isActive: true,
    });
    await expect(
      service.assign({ cardUid: 'a1', userId: 7 }, admin),
    ).rejects.toMatchObject({
      response: { data: { currentOwner: { id: 9 } } },
    });
    expect(repository.saveCard).not.toHaveBeenCalled();
  });

  it('thẻ đã thu hồi gán lại được và ghi lịch sử ASSIGN', async () => {
    lockedCard = Object.assign(new RfidCard(), {
      cardUid: 'A1',
      userId: 9,
      isActive: false,
    });
    const result = await service.assign({ cardUid: ' a1 ', userId: 7 }, admin);
    expect(result).toMatchObject({ cardUid: 'A1', userId: 7, isActive: true });
    expect(repository.addHistory).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'ASSIGN' }),
    );
  });
});

describe('AdminPackagesService', () => {
  it('gói đã phát sinh lượt gửi xe không xóa được', async () => {
    const repository = {
      findById: jest
        .fn()
        .mockResolvedValue(Object.assign(new ServicePackage(), { id: 3 })),
      usageCounts: jest.fn().mockResolvedValue(new Map([[3, 2]])),
      remove: jest.fn().mockResolvedValue({ status: 'in_use' }),
    };
    const service = new AdminPackagesService(
      repository as unknown as AdminPackageRepository,
      audit,
      parameters,
    );
    await expect(service.remove(3, admin)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(repository.remove).toHaveBeenCalledWith(3);
  });
});

describe('AdminCamerasService - ROI', () => {
  const repository = {
    findById: jest.fn().mockResolvedValue(
      Object.assign(new CameraConfig(), {
        id: 'c1',
        cameraCode: 'CAM',
        type: CameraType.ENTRY_GATE,
      }),
    ),
    save: jest.fn((c: CameraConfig) => Promise.resolve(c)),
    violationCounts: jest.fn().mockResolvedValue(new Map()),
  };
  const service = new AdminCamerasService(
    repository as unknown as AdminCameraRepository,
    {} as HttpService,
    audit,
    { get: jest.fn() } as unknown as ConfigService,
  );

  it.each([
    [
      [
        [0.1, 0.1],
        [0.5, 0.5],
      ],
    ],
    [
      [
        [0.1, 0.1],
        [1.2, 0.5],
        [0.3, 0.9],
      ],
    ],
  ])('ROI không hợp lệ -> 400 (%j)', async (roi) => {
    await expect(
      service.update('c1', { roi: roi as [number, number][] }, admin),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('ROI hợp lệ lưu dạng JSON và trả lại đúng điểm', async () => {
    const result = await service.update(
      'c1',
      {
        roi: [
          [0.1, 0.1],
          [0.9, 0.1],
          [0.5, 0.9],
        ],
      },
      admin,
    );
    expect(result.roi).toEqual([
      [0.1, 0.1],
      [0.9, 0.1],
      [0.5, 0.9],
    ]);
  });
});
