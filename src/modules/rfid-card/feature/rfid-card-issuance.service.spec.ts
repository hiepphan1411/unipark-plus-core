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
import { DataSource, EntityManager } from 'typeorm';
import { RfidCardIssuanceService } from './rfid-card-issuance.service';
import { RfidCard } from '../../vehicle-checkin/data-access/rfid-card.entity';
import { User } from '../../auth/data-access/user.entity';
import { RfidCardBatch } from '../data-access/rfid-card-batch.entity';
import { RfidCardRequest } from '../data-access/rfid-card-request.entity';
import {
  RfidCardBatchRepository,
  emptyCounts,
} from '../data-access/rfid-card-batch.repository';
import { RfidCardRequestRepository } from '../data-access/rfid-card-request.repository';
import { RfidCardOwnerRepository } from '../data-access/rfid-card-owner.repository';
import { NotificationService } from '../../notification/feature/notification.service';
import { NotificationType } from '../../notification/util/notification.constants';
import { SystemService } from '../../system/feature/system/system.service';
import { RfidCardAction } from '../../admin/util/admin.constants';
import { UserRole } from '../../auth/util/auth.constants';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import {
  RfidCardRequestStatus,
  RfidCardRequestType,
} from '../util/rfid-card.constants';

const guard: RequestUser = {
  userId: 50,
  role: UserRole.SECURITY,
  tokenVersion: 0,
};
const admin: RequestUser = {
  userId: 60,
  role: UserRole.ADMIN,
  tokenVersion: 0,
};

function buildRequest(
  overrides: Partial<RfidCardRequest> = {},
): RfidCardRequest {
  return Object.assign(new RfidCardRequest(), {
    id: 'req-1',
    batchId: 'batch-1',
    userId: 7,
    type: RfidCardRequestType.NEW,
    status: RfidCardRequestStatus.PENDING,
    note: null,
    replacedCardUid: null,
    cardUid: null,
    rejectReason: null,
    processedBy: null,
    approvedAt: null,
    issuedAt: null,
    rejectedAt: null,
    cancelledAt: null,
    createdAt: new Date(),
    ...overrides,
  });
}

describe('RfidCardIssuanceService', () => {
  const manager = {} as EntityManager;
  let batches: jest.Mocked<
    Pick<
      RfidCardBatchRepository,
      'findById' | 'save' | 'countByStatus' | 'hasRequests' | 'delete'
    >
  >;
  let requests: jest.Mocked<
    Pick<RfidCardRequestRepository, 'lockById' | 'save' | 'findWithRelations'>
  >;
  let cards: jest.Mocked<
    Pick<
      RfidCardOwnerRepository,
      'lockByUid' | 'saveCard' | 'deactivateOthers' | 'addHistory' | 'findUser'
    >
  >;
  let notificationService: jest.Mocked<Pick<NotificationService, 'send'>>;
  let service: RfidCardIssuanceService;
  let stored: RfidCardRequest;

  beforeEach(() => {
    configuredValues.clear();
    stored = buildRequest();
    batches = {
      findById: jest.fn(),
      save: jest.fn((batch: RfidCardBatch) =>
        Promise.resolve(
          Object.assign(batch, { id: 'batch-1', createdAt: new Date() }),
        ),
      ),
      countByStatus: jest.fn().mockResolvedValue(new Map()),
      hasRequests: jest.fn().mockResolvedValue(false),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    requests = {
      lockById: jest.fn((_m: EntityManager, _id: string) =>
        Promise.resolve<RfidCardRequest | null>(stored),
      ),
      save: jest.fn((_m, request: RfidCardRequest) => Promise.resolve(request)),
      findWithRelations: jest.fn((_id: string) =>
        Promise.resolve<RfidCardRequest | null>(stored),
      ),
    };
    cards = {
      lockByUid: jest.fn().mockResolvedValue(null),
      saveCard: jest.fn((_m, card: RfidCard) =>
        Promise.resolve(Object.assign(card, { id: 'card-9' })),
      ),
      deactivateOthers: jest.fn().mockResolvedValue(undefined),
      addHistory: jest.fn().mockResolvedValue(undefined),
      findUser: jest.fn(),
    };
    notificationService = { send: jest.fn().mockResolvedValue(undefined) };
    const systemService = { record: jest.fn().mockResolvedValue(undefined) };
    const dataSource = {
      transaction: jest.fn((cb: (m: EntityManager) => unknown) => cb(manager)),
    } as unknown as DataSource;

    service = new RfidCardIssuanceService(
      dataSource,
      batches as unknown as RfidCardBatchRepository,
      requests as unknown as RfidCardRequestRepository,
      cards as unknown as RfidCardOwnerRepository,
      notificationService as unknown as NotificationService,
      systemService as unknown as SystemService,
      parameters,
    );
  });

  it('không mở đợt có giờ kết thúc trước giờ bắt đầu', async () => {
    await expect(
      service.createBatch(
        {
          name: 'Đợt lỗi',
          registrationStartAt: '2026-11-01T00:00:00Z',
          registrationEndAt: '2026-10-01T00:00:00Z',
        },
        admin,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(batches.save).not.toHaveBeenCalled();
  });

  it('không hạ số suất xuống dưới số đã đăng ký', async () => {
    batches.findById.mockResolvedValue(
      Object.assign(new RfidCardBatch(), {
        id: 'batch-1',
        registrationStartAt: new Date('2026-10-01T00:00:00Z'),
        registrationEndAt: new Date('2026-11-01T00:00:00Z'),
        capacity: 50,
        closedAt: null,
      }),
    );
    batches.countByStatus.mockResolvedValue(
      new Map([
        [
          'batch-1',
          {
            ...emptyCounts(),
            [RfidCardRequestStatus.PENDING]: 4,
            [RfidCardRequestStatus.ISSUED]: 3,
          },
        ],
      ]),
    );

    await expect(
      service.updateBatch('batch-1', { capacity: 5 }, admin),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('không xoá đợt đã có người đăng ký', async () => {
    batches.findById.mockResolvedValue(new RfidCardBatch());
    batches.hasRequests.mockResolvedValue(true);

    await expect(service.deleteBatch('batch-1', admin)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(batches.delete).not.toHaveBeenCalled();
  });

  it('duyệt yêu cầu và báo cho chủ thẻ', async () => {
    await service.approve('req-1', guard);

    expect(stored.status).toBe(RfidCardRequestStatus.APPROVED);
    expect(stored.processedBy).toBe(guard.userId);
    expect(notificationService.send).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 7,
        type: NotificationType.RFID_CARD_REQUEST_UPDATED,
      }),
    );
  });

  it('cấp thẻ: chuẩn hoá UID, gán cho chủ yêu cầu, vô hiệu thẻ cũ, đóng yêu cầu', async () => {
    stored.status = RfidCardRequestStatus.APPROVED;

    await service.issue('req-1', { cardUid: ' a1b2 c3d4 ' }, guard);

    expect(cards.saveCard).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        cardUid: 'A1B2C3D4',
        userId: 7,
        isActive: true,
        lockedAt: null,
        lostAt: null,
      }),
    );
    expect(cards.deactivateOthers).toHaveBeenCalledWith(manager, 7, 'card-9');
    expect(cards.addHistory).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ action: RfidCardAction.ASSIGN }),
    );
    expect(stored).toMatchObject({
      status: RfidCardRequestStatus.ISSUED,
      cardUid: 'A1B2C3D4',
    });
  });

  it('cấp thẻ: UID đang thuộc người khác thì 409, không gán đè', async () => {
    cards.lockByUid.mockResolvedValue(
      Object.assign(new RfidCard(), {
        cardUid: 'A1B2C3D4',
        userId: 99,
        isActive: true,
      }),
    );
    cards.findUser.mockResolvedValue(
      Object.assign(new User(), { id: 99, email: 'khac@iuh.edu.vn' }),
    );

    await expect(
      service.issue('req-1', { cardUid: 'A1B2C3D4' }, guard),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(cards.saveCard).not.toHaveBeenCalled();
    expect(stored.status).toBe(RfidCardRequestStatus.PENDING);
  });

  it('không xử lý lại yêu cầu đã cấp', async () => {
    stored.status = RfidCardRequestStatus.ISSUED;

    await expect(
      service.reject('req-1', { reason: 'Trùng' }, admin),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  const batchInput = (capacity?: number | null) => ({
    name: 'Đợt kiểm thử',
    registrationStartAt: '2026-11-01T00:00:00Z',
    registrationEndAt: '2026-12-01T00:00:00Z',
    capacity,
  });
  it.each([4, 5])(
    'accepts capacity %i at/below configured maximum',
    async (capacity) => {
      configuredValues.set('MAX_BATCH_CAPACITY', '5');
      await service.createBatch(batchInput(capacity), admin);
      expect(batches.save).toHaveBeenCalledWith(
        expect.objectContaining({ capacity }),
      );
    },
  );
  it('rejects capacity above the configured maximum before saving', async () => {
    configuredValues.set('MAX_BATCH_CAPACITY', '5');
    await expect(service.createBatch(batchInput(6), admin)).rejects.toThrow(
      '1 đến 5',
    );
    expect(batches.save).not.toHaveBeenCalled();
  });
  it('allows null capacity even when the configured maximum is small', async () => {
    configuredValues.set('MAX_BATCH_CAPACITY', '1');
    await service.createBatch(batchInput(null), admin);
    expect(batches.save).toHaveBeenCalledWith(
      expect.objectContaining({ capacity: null }),
    );
  });
  it('allows values above the former DTO maximum when configured', async () => {
    configuredValues.set('MAX_BATCH_CAPACITY', '200000');
    await service.createBatch(batchInput(100001), admin);
    expect(batches.save).toHaveBeenCalledWith(
      expect.objectContaining({ capacity: 100001 }),
    );
  });
  it('validates capacity updates but allows metadata-only updates of old batches', async () => {
    configuredValues.set('MAX_BATCH_CAPACITY', '5');
    const batch = Object.assign(new RfidCardBatch(), {
      ...batchInput(100),
      id: 'batch-1',
    });
    batch.registrationStartAt = new Date('2026-11-01T00:00:00Z');
    batch.registrationEndAt = new Date('2026-12-01T00:00:00Z');
    batches.findById.mockResolvedValue(batch);
    await service.updateBatch('batch-1', { name: 'Sửa tên' }, admin);
    expect(batch.capacity).toBe(100);
    batches.save.mockClear();
    await expect(
      service.updateBatch('batch-1', { capacity: 6 }, admin),
    ).rejects.toThrow('1 đến 5');
    expect(batches.save).not.toHaveBeenCalled();
  });
  it('enforces the configured rejection reason bound before modifying request state', async () => {
    configuredValues.set('RFID_NOTE_MAX_LENGTH', '4');
    await expect(
      service.reject('req-1', { reason: '12345' }, admin),
    ).rejects.toThrow('4 ký tự');
    expect(requests.lockById).not.toHaveBeenCalled();
    expect(requests.save).not.toHaveBeenCalled();
    await service.reject('req-1', { reason: '1234' }, admin);
    expect(stored.rejectReason).toBe('1234');
  });
});
