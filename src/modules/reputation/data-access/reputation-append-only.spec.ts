import { DataSource, getMetadataArgsStorage } from 'typeorm';
import { ReputationEvent } from './reputation-event.entity';
import { ReputationComplaint } from './reputation-complaint.entity';
import { ReputationEventRepository } from './reputation-event.repository';
import { ReputationLookupRepository } from './reputation-lookup.repository';
import {
  AppendOnlyViolationError,
  ReputationEventAppendOnlySubscriber,
} from './reputation-event-append-only.subscriber';
import { ReputationEventType } from '../util/reputation.constants';

describe('Append-only enforcement - reputation_events', () => {
  it('repository không có update/delete/softDelete/save/remove', () => {
    const proto = ReputationEventRepository.prototype as unknown as Record<
      string,
      unknown
    >;
    for (const method of [
      'update',
      'delete',
      'softDelete',
      'save',
      'remove',
      'restore',
    ]) {
      expect(proto[method]).toBeUndefined();
    }
    expect(typeof proto.create).toBe('function');
  });

  it('entity không đăng ký hook BeforeUpdate/AfterUpdate nào', () => {
    const listeners = getMetadataArgsStorage().entityListeners.filter(
      (listener) =>
        listener.target === ReputationEvent ||
        listener.target === ReputationComplaint,
    );
    expect(listeners).toHaveLength(0);
  });

  it('entity không có UpdateDateColumn', () => {
    const updateColumns = getMetadataArgsStorage().columns.filter(
      (column) =>
        column.target === ReputationEvent && column.mode === 'updateDate',
    );
    expect(updateColumns).toHaveLength(0);
  });

  describe('subscriber tầng ORM', () => {
    const dataSource = {
      subscribers: [] as unknown[],
    } as unknown as DataSource;
    const subscriber = new ReputationEventAppendOnlySubscriber(dataSource);

    it('tự đăng ký vào DataSource và chỉ lắng nghe ReputationEvent', () => {
      expect(dataSource.subscribers).toContain(subscriber);
      expect(subscriber.listenTo()).toBe(ReputationEvent);
    });

    it.each(['beforeUpdate', 'beforeRemove', 'beforeSoftRemove'] as const)(
      '%s ném AppendOnlyViolationError',
      (hook) => {
        expect(() => subscriber[hook]()).toThrow(AppendOnlyViolationError);
      },
    );
  });

  it('create() chỉ INSERT, không bao giờ gọi save()/update()', async () => {
    const headQb = {
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(null),
    };
    const manager = {
      query: jest.fn().mockResolvedValue([]),
      createQueryBuilder: jest.fn(() => headQb),
      insert: jest.fn().mockResolvedValue({
        generatedMaps: [{ id: 'new-id', occurredAt: new Date() }],
      }),
      create: jest.fn((_entity: unknown, data: object) =>
        Object.assign(new ReputationEvent(), data),
      ),
      save: jest.fn(),
      update: jest.fn(),
    };
    const repository = new ReputationEventRepository({} as never);

    const created = await repository.create(manager as never, {
      userId: 1,
      eventType: ReputationEventType.VIOLATION_MINOR,
      impactPoints: -3,
      pointsBefore: 100,
      pointsAfter: 97,
      cameraId: null,
      evidenceUrl: null,
      handledBy: null,
      note: null,
      complaintId: null,
    });

    expect(manager.insert).toHaveBeenCalledTimes(1);
    expect(manager.save).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
    expect(created.id).toBe('new-id');
  });

  it('lockUser dùng SELECT ... FOR UPDATE (pessimistic_write)', async () => {
    const qb = {
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(null),
    };
    const manager = { createQueryBuilder: jest.fn(() => qb) };
    const repository = new ReputationLookupRepository(
      {} as never,
      {} as never,
      {} as never,
    );

    await repository.lockUser(manager as never, 1);

    expect(qb.setLock).toHaveBeenCalledWith('pessimistic_write');
  });
});
