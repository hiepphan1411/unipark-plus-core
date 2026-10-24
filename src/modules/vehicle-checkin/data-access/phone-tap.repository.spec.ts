import Redis from 'ioredis';
import { PhoneTapRepository } from './phone-tap.repository';

/** Redis giả trong bộ nhớ, đủ cho các lệnh repository dùng. */
function fakeRedis() {
  const store = new Map<string, string>();
  const tx = {
    del: (...keys: string[]) => {
      keys.forEach((key) => store.delete(key));
      return tx;
    },
    set: (key: string, value: string) => {
      store.set(key, value);
      return tx;
    },
    exec: () => Promise.resolve([]),
  };
  const redis = {
    store,
    get: jest.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
    set: jest.fn((key: string, value: string) => {
      store.set(key, value);
      return Promise.resolve('OK');
    }),
    del: jest.fn((...keys: string[]) => {
      keys.forEach((key) => store.delete(key));
      return Promise.resolve(keys.length);
    }),
    ttl: jest.fn(() => Promise.resolve(30)),
    multi: jest.fn(() => tx),
    // Mô phỏng CLAIM_SCRIPT: GET rồi DEL
    eval: jest.fn((_script: string, _n: number, key: string) => {
      const value = store.get(key) ?? null;
      store.delete(key);
      return Promise.resolve(value);
    }),
  };
  return redis;
}

const TOKEN_A = 'a'.repeat(32);
const TOKEN_B = 'b'.repeat(32);

describe('PhoneTapRepository', () => {
  let redis: ReturnType<typeof fakeRedis>;
  let repo: PhoneTapRepository;

  beforeEach(() => {
    redis = fakeRedis();
    repo = new PhoneTapRepository(redis as unknown as Redis);
  });

  it('mã chỉ đổi được một lần', async () => {
    await repo.arm(42, TOKEN_A, 60);

    await expect(repo.claim(TOKEN_A, 'entry')).resolves.toBe(42);
    await expect(repo.claim(TOKEN_A, 'entry')).resolves.toBeNull();
    await expect(repo.getStatus(TOKEN_A)).resolves.toMatchObject({
      stage: 'PROCESSING',
      direction: 'entry',
    });
  });

  it('bấm "Bắt đầu chạm" lần nữa thì mã cũ không dùng được nữa', async () => {
    await repo.arm(42, TOKEN_A, 60);
    await repo.arm(42, TOKEN_B, 60);

    await expect(repo.claim(TOKEN_A, 'entry')).resolves.toBeNull();
    await expect(repo.claim(TOKEN_B, 'entry')).resolves.toBe(42);
  });

  it('làn bận: mã vẫn còn, trạng thái có ghi chú GATE_BUSY', async () => {
    await repo.arm(42, TOKEN_A, 60);
    await repo.markBusy(TOKEN_A, 'exit');

    await expect(repo.getStatus(TOKEN_A)).resolves.toMatchObject({
      stage: 'WAITING',
      notice: 'GATE_BUSY',
      direction: 'exit',
    });
    await expect(repo.claim(TOKEN_A, 'exit')).resolves.toBe(42);
  });

  it('huỷ chỉ áp dụng cho mã còn đang chờ của đúng chủ', async () => {
    await repo.arm(42, TOKEN_A, 60);
    await repo.cancel(TOKEN_A, 7);
    await expect(repo.getStatus(TOKEN_A)).resolves.not.toBeNull();

    await repo.cancel(TOKEN_A, 42);
    await expect(repo.getStatus(TOKEN_A)).resolves.toBeNull();
    await expect(repo.claim(TOKEN_A, 'entry')).resolves.toBeNull();
  });
});
