import { Logger } from '@nestjs/common';
import { ReputationEventRepository } from '../data-access/reputation-event.repository';
import { LedgerIntegrityCron } from './ledger-integrity.cron';

describe('LedgerIntegrityCron', () => {
  let repo: { verifyChain: jest.Mock };
  let cron: LedgerIntegrityCron;
  let logSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    logSpy = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    repo = { verifyChain: jest.fn() };
    cron = new LedgerIntegrityCron(
      repo as unknown as ReputationEventRepository,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  it('chuỗi toàn vẹn: ghi mã đầu chuỗi ra log', async () => {
    repo.verifyChain.mockResolvedValue({
      ok: true,
      checked: 3,
      headSeq: 3,
      headHash: 'abc',
      unchainedCount: 31,
    });
    await expect(cron.handleVerify()).resolves.toBe(true);
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('#3 abc'));
    expect(logSpy).toHaveBeenCalledWith(
      expect.stringContaining('31 sự kiện ngoài chuỗi'),
    );
  });

  it('chuỗi gãy: báo lỗi kèm dòng bị can thiệp', async () => {
    repo.verifyChain.mockResolvedValue({
      ok: false,
      checked: 1,
      headSeq: 1,
      headHash: 'x',
      brokenAt: {
        id: 'e2',
        chainSeq: 2,
        reason: 'nội dung dòng không khớp row_hash',
      },
    });
    await expect(cron.handleVerify()).resolves.toBe(false);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('e2'));
  });

  it('lỗi CSDL không làm sập tiến trình', async () => {
    repo.verifyChain.mockRejectedValue(new Error('DB down'));
    await expect(cron.handleVerify()).resolves.toBe(false);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('DB down'));
  });
});
