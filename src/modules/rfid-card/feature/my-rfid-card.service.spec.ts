import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { parseRuntimePolicy } from '../../system/util/runtime-parameter.policy';
import { ADMIN_POLICY } from '../../admin/util/admin-parameters.policy';

const configuredValues = new Map<string, string>();
const parameters = {
  readPolicy: jest.fn(async () =>
    parseRuntimePolicy(ADMIN_POLICY, configuredValues),
  ),
} as unknown as SystemParametersService;

import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import { MyRfidCardService } from './my-rfid-card.service';
import { RfidCard } from '../../vehicle-checkin/data-access/rfid-card.entity';
import { RfidCardBatch } from '../data-access/rfid-card-batch.entity';
import { RfidCardRequest } from '../data-access/rfid-card-request.entity';
import { RfidCardOwnerRepository } from '../data-access/rfid-card-owner.repository';
import {
  RfidCardBatchRepository,
  emptyCounts,
} from '../data-access/rfid-card-batch.repository';
import { RfidCardRequestRepository } from '../data-access/rfid-card-request.repository';
import { SystemService } from '../../system/feature/system/system.service';
import { RfidCardAction } from '../../admin/util/admin.constants';
import {
  RfidCardBatchStatus,
  RfidCardRequestStatus,
  RfidCardRequestType,
  RfidCardStatus,
  RfidRegisterBlockReason,
} from '../util/rfid-card.constants';

const USER_ID = 7;
const HOUR = 60 * 60 * 1000;

function buildCard(overrides: Partial<RfidCard> = {}): RfidCard {
  return Object.assign(new RfidCard(), {
    id: 'card-1',
    cardUid: 'A1B2C3D4',
    userId: USER_ID,
    isActive: true,
    lockedAt: null,
    lostAt: null,
    issuedAt: new Date('2026-09-01T00:00:00Z'),
    createdAt: new Date('2026-09-01T00:00:00Z'),
    updatedAt: new Date('2026-09-01T00:00:00Z'),
    ...overrides,
  });
}

function buildBatch(overrides: Partial<RfidCardBatch> = {}): RfidCardBatch {
  const now = Date.now();
  return Object.assign(new RfidCardBatch(), {
    id: 'batch-1',
    name: 'Đợt 1',
    description: null,
    registrationStartAt: new Date(now - HOUR),
    registrationEndAt: new Date(now + HOUR),
    capacity: 10,
    pickupInfo: 'Phòng quản lý bãi xe',
    closedAt: null,
    createdBy: 1,
    ...overrides,
  });
}

describe('MyRfidCardService', () => {
  const manager = {} as EntityManager;
  let cards: jest.Mocked<
    Pick<
      RfidCardOwnerRepository,
      | 'findHolderName'
      | 'findByUser'
      | 'hasUsableCard'
      | 'findLatestLost'
      | 'lockOwnedCard'
      | 'saveCard'
      | 'addHistory'
    >
  >;
  let batches: jest.Mocked<
    Pick<
      RfidCardBatchRepository,
      'findVisibleForMembers' | 'countByStatus' | 'lockById' | 'countTaken'
    >
  >;
  let requests: jest.Mocked<
    Pick<
      RfidCardRequestRepository,
      | 'findOpenByUser'
      | 'findRecentByUser'
      | 'findWithRelations'
      | 'lockById'
      | 'save'
    >
  >;
  let systemService: jest.Mocked<Pick<SystemService, 'record'>>;
  let service: MyRfidCardService;

  beforeEach(() => {
    configuredValues.clear();
    cards = {
      findHolderName: jest.fn().mockResolvedValue('Nguyễn Văn A'),
      findByUser: jest.fn().mockResolvedValue([]),
      hasUsableCard: jest.fn().mockResolvedValue(false),
      findLatestLost: jest.fn().mockResolvedValue(null),
      lockOwnedCard: jest.fn(),
      saveCard: jest.fn((_m, card: RfidCard) => Promise.resolve(card)),
      addHistory: jest.fn().mockResolvedValue(undefined),
    };
    batches = {
      findVisibleForMembers: jest.fn().mockResolvedValue([]),
      countByStatus: jest.fn().mockResolvedValue(new Map()),
      lockById: jest.fn(),
      countTaken: jest.fn().mockResolvedValue(0),
    };
    requests = {
      findOpenByUser: jest.fn().mockResolvedValue(null),
      findRecentByUser: jest.fn().mockResolvedValue([]),
      findWithRelations: jest.fn(),
      lockById: jest.fn(),
      save: jest.fn((_m, request: RfidCardRequest) =>
        Promise.resolve(
          Object.assign(request, { id: 'req-1', createdAt: new Date() }),
        ),
      ),
    };
    systemService = { record: jest.fn().mockResolvedValue(undefined) };
    const dataSource = {
      transaction: jest.fn((cb: (m: EntityManager) => unknown) => cb(manager)),
    } as unknown as DataSource;

    service = new MyRfidCardService(
      dataSource,
      cards as unknown as RfidCardOwnerRepository,
      batches as unknown as RfidCardBatchRepository,
      requests as unknown as RfidCardRequestRepository,
      systemService as unknown as SystemService,
      parameters,
    );
  });

  describe('getOverview', () => {
    it('chỉ trả 4 ký tự cuối UID và chặn đăng ký khi còn thẻ hiệu lực', async () => {
      cards.findByUser.mockResolvedValue([buildCard({ lockedAt: new Date() })]);
      const batch = buildBatch();
      batches.findVisibleForMembers.mockResolvedValue([batch]);
      batches.countByStatus.mockResolvedValue(
        new Map([
          [batch.id, { ...emptyCounts(), [RfidCardRequestStatus.PENDING]: 3 }],
        ]),
      );

      const result = await service.getOverview(USER_ID);

      expect(result.cards[0]).toMatchObject({
        last4: 'C3D4',
        status: RfidCardStatus.LOCKED,
      });
      expect(JSON.stringify(result)).not.toContain('A1B2C3D4');
      expect(result.canRegister).toBe(false);
      expect(result.registerBlockedReason).toBe(
        RfidRegisterBlockReason.HAS_USABLE_CARD,
      );
      expect(result.batches[0]).toMatchObject({
        status: RfidCardBatchStatus.OPEN,
        remaining: 7,
      });
    });

    it('thẻ đã báo mất không chặn đăng ký', async () => {
      cards.findByUser.mockResolvedValue([
        buildCard({ isActive: false, lostAt: new Date() }),
      ]);

      const result = await service.getOverview(USER_ID);

      expect(result.cards[0].status).toBe(RfidCardStatus.LOST);
      expect(result.canRegister).toBe(true);
    });
  });

  describe('lock / unlock / reportLost', () => {
    it('khoá thẻ ghi locked_at và lịch sử LOCK', async () => {
      cards.lockOwnedCard.mockResolvedValue(buildCard());

      const result = await service.lock(USER_ID, 'card-1');

      expect(result.status).toBe(RfidCardStatus.LOCKED);
      expect(cards.addHistory).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({
          action: RfidCardAction.LOCK,
          actorId: USER_ID,
        }),
      );
    });

    it('không khoá lại thẻ đang khoá', async () => {
      cards.lockOwnedCard.mockResolvedValue(
        buildCard({ lockedAt: new Date() }),
      );

      await expect(service.lock(USER_ID, 'card-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(cards.saveCard).not.toHaveBeenCalled();
    });

    it('thẻ của người khác coi như không tồn tại', async () => {
      cards.lockOwnedCard.mockResolvedValue(null);

      await expect(service.unlock(USER_ID, 'card-x')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('báo mất vô hiệu thẻ vĩnh viễn và không mở khoá lại được', async () => {
      const card = buildCard();
      cards.lockOwnedCard.mockResolvedValue(card);

      const result = await service.reportLost(USER_ID, 'card-1', {
        note: ' Rơi ở căn tin ',
      });

      expect(result.status).toBe(RfidCardStatus.LOST);
      expect(card.isActive).toBe(false);
      expect(cards.addHistory).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({
          action: RfidCardAction.REPORT_LOST,
          note: 'Rơi ở căn tin',
        }),
      );

      await expect(service.unlock(USER_ID, 'card-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });

  describe('register', () => {
    it('tạo yêu cầu thay thế khi đã có thẻ báo mất', async () => {
      batches.lockById.mockResolvedValue(buildBatch());
      cards.findLatestLost.mockResolvedValue(
        buildCard({ isActive: false, lostAt: new Date() }),
      );

      const result = await service.register(USER_ID, { batchId: 'batch-1' });

      expect(result).toMatchObject({
        type: RfidCardRequestType.REPLACEMENT,
        status: RfidCardRequestStatus.PENDING,
      });
      expect(requests.save).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({ replacedCardUid: 'A1B2C3D4' }),
      );
    });

    it('chặn khi còn thẻ hiệu lực', async () => {
      cards.hasUsableCard.mockResolvedValue(true);

      await expect(
        service.register(USER_ID, { batchId: 'batch-1' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(batches.lockById).not.toHaveBeenCalled();
    });

    it('chặn khi đợt chưa mở', async () => {
      batches.lockById.mockResolvedValue(
        buildBatch({ registrationStartAt: new Date(Date.now() + HOUR) }),
      );

      await expect(
        service.register(USER_ID, { batchId: 'batch-1' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('chặn khi đợt hết suất', async () => {
      batches.lockById.mockResolvedValue(buildBatch({ capacity: 2 }));
      batches.countTaken.mockResolvedValue(2);

      await expect(
        service.register(USER_ID, { batchId: 'batch-1' }),
      ).rejects.toThrow('Đợt đăng ký đã hết suất');
    });

    it('đổi lỗi unique index (bấm 2 lần song song) thành 409', async () => {
      batches.lockById.mockResolvedValue(buildBatch());
      const duplicate = new QueryFailedError('INSERT', [], new Error('dup'));
      Object.assign(duplicate, { driverError: { code: '23505' } });
      requests.save.mockRejectedValue(duplicate);

      await expect(
        service.register(USER_ID, { batchId: 'batch-1' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('cancelRequest', () => {
    it('chỉ huỷ được yêu cầu đang chờ duyệt', async () => {
      requests.lockById.mockResolvedValue(
        Object.assign(new RfidCardRequest(), {
          id: 'req-1',
          userId: USER_ID,
          status: RfidCardRequestStatus.APPROVED,
        }),
      );

      await expect(
        service.cancelRequest(USER_ID, 'req-1'),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  it.each(['register', 'reportLost'] as const)(
    'enforces configured note length for %s before writing',
    async (action) => {
      configuredValues.set('RFID_NOTE_MAX_LENGTH', '5');
      const result =
        action === 'register'
          ? service.register(USER_ID, { batchId: 'batch-1', note: '123456' })
          : service.reportLost(USER_ID, 'card-1', { note: '123456' });
      await expect(result).rejects.toThrow('5 ký tự');
      expect(cards.saveCard).not.toHaveBeenCalled();
      expect(requests.save).not.toHaveBeenCalled();
    },
  );
  it('accepts a configured note longer than the former DTO bound', async () => {
    configuredValues.set('RFID_NOTE_MAX_LENGTH', '400');
    batches.lockById.mockResolvedValue(buildBatch());
    await service.register(USER_ID, {
      batchId: 'batch-1',
      note: 'a'.repeat(350),
    });
    expect(requests.save).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ note: 'a'.repeat(350) }),
    );
  });
  it('counts Unicode characters like the original MaxLength validator', async () => {
    configuredValues.set('RFID_NOTE_MAX_LENGTH', '1');
    cards.lockOwnedCard.mockResolvedValue(buildCard());
    await expect(
      service.reportLost(USER_ID, 'card-1', { note: '😀' }),
    ).resolves.toMatchObject({ status: RfidCardStatus.LOST });
    await expect(
      service.reportLost(USER_ID, 'card-1', { note: '😀a' }),
    ).rejects.toThrow('1 ký tự');
  });
});
