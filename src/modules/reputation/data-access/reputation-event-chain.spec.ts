import { EntityManager, Repository } from 'typeorm';
import {
  LEDGER_CHAIN_LOCK_KEY,
  NewReputationEvent,
  ReputationEventRepository,
} from './reputation-event.repository';
import { ReputationEvent } from './reputation-event.entity';
import { ReputationEventType } from '../util/reputation.constants';
import {
  GENESIS_HASH,
  computeEventHash,
} from '../util/reputation-hash-chain.util';

const data: NewReputationEvent = {
  userId: 7,
  eventType: ReputationEventType.VIOLATION_MINOR,
  impactPoints: -3,
  pointsBefore: 100,
  pointsAfter: 97,
  cameraId: null,
  evidenceUrl: null,
  handledBy: null,
  note: null,
  complaintId: null,
};

function mockManager(head: Partial<ReputationEvent> | null) {
  const qb = {
    select: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue(head),
  };
  const order: string[] = [];
  const manager = {
    query: jest.fn(() => {
      order.push('lock');
      return Promise.resolve([]);
    }),
    createQueryBuilder: jest.fn(() => {
      order.push('head');
      return qb;
    }),
    insert: jest.fn(() => {
      order.push('insert');
      return Promise.resolve({ generatedMaps: [{ id: 'new-id' }] });
    }),
    create: jest.fn((_e, row: object) => ({ ...row })),
  };
  return { manager, order };
}

describe('ReputationEventRepository.create - nối chuỗi băm', () => {
  const repo = new ReputationEventRepository(
    {} as unknown as Repository<ReputationEvent>,
  );

  it('sự kiện đầu tiên: chain_seq 1, prev_hash = genesis; khoá trước khi đọc đầu chuỗi', async () => {
    const { manager, order } = mockManager(null);
    const event = await repo.create(manager as unknown as EntityManager, data);
    expect(manager.query).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock($1)',
      [LEDGER_CHAIN_LOCK_KEY],
    );
    expect(order).toEqual(['lock', 'head', 'insert']);
    expect(event.chainSeq).toBe('1');
    expect(event.prevHash).toBe(GENESIS_HASH);
    expect(event.id).toBe('new-id');
    expect(event.rowHash).toBe(
      computeEventHash({
        ...data,
        chainSeq: 1,
        prevHash: GENESIS_HASH,
        occurredAt: event.occurredAt,
      }),
    );
  });

  it('nối tiếp đầu chuỗi hiện có', async () => {
    const { manager } = mockManager({
      chainSeq: '41',
      rowHash: 'a'.repeat(64),
    });
    const event = await repo.create(manager as unknown as EntityManager, data);
    expect(event.chainSeq).toBe('42');
    expect(event.prevHash).toBe('a'.repeat(64));
    const inserted = (
      manager.insert.mock.calls[0] as unknown[]
    )[1] as ReputationEvent;
    expect(inserted.occurredAt).toBeInstanceOf(Date);
    expect(inserted.rowHash).toBe(event.rowHash);
  });
});
