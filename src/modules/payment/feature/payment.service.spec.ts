import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { PaymentService } from './payment.service';
import { WalletRepository } from '../data-access/wallet.repository';
import { TransactionRepository } from '../data-access/transaction.repository';
import { ServicePackageRepository } from '../data-access/service-package.repository';
import { QrCodeService } from './qr-code.service';
import { WalletGateway } from './wallet.gateway';
import { Wallet } from '../data-access/wallet.entity';
import { Transaction } from '../data-access/transaction.entity';
import { ServicePackage } from '../data-access/service-package.entity';
import { TransactionStatus, TransactionType } from '../util/payment.constants';
import { InsufficientBalanceException } from '../exceptions/insufficient-balance.exception';
import { SepayWebhookPayloadDto } from '../dto/sepay-webhook-payload.dto';

function buildWallet(overrides: Partial<Wallet> = {}): Wallet {
  return Object.assign(new Wallet(), {
    id: 1,
    userId: 42,
    balance: '100000.00',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });
}

function buildTransaction(overrides: Partial<Transaction> = {}): Transaction {
  return Object.assign(new Transaction(), {
    id: 1,
    walletId: 1,
    amount: '50000.00',
    type: TransactionType.TOPUP,
    status: TransactionStatus.PENDING,
    referenceCode: 'UPABCDEFGH',
    sepayTransactionId: null,
    sepayRawPayload: null,
    createdAt: new Date(),
    ...overrides,
  });
}

function buildWebhookPayload(
  overrides: Partial<SepayWebhookPayloadDto> = {},
): SepayWebhookPayloadDto {
  return Object.assign(new SepayWebhookPayloadDto(), {
    id: 92704,
    gateway: 'Vietcombank',
    transactionDate: '2026-01-01 10:00:00',
    accountNumber: '0123456789',
    code: null,
    content: 'NGUYEN VAN A chuyen tien UPABCDEFGH',
    transferType: 'in',
    transferAmount: 50000,
    accumulated: 100000,
    subAccount: null,
    referenceCode: 'FT23091912345678',
    description: 'Ghi nhan giao dich',
    ...overrides,
  });
}

describe('PaymentService', () => {
  let service: PaymentService;
  let walletRepository: jest.Mocked<
    Pick<
      WalletRepository,
      'findOrCreateByUserId' | 'lockByUserId' | 'lockById' | 'save'
    >
  >;
  let transactionRepository: jest.Mocked<
    Pick<
      TransactionRepository,
      | 'findBySepayTransactionId'
      | 'findPendingTopupByReferenceCode'
      | 'create'
      | 'createWithManager'
      | 'saveWithManager'
      | 'findByWalletIdPaginated'
    >
  >;
  let servicePackageRepository: jest.Mocked<
    Pick<ServicePackageRepository, 'findActiveById'>
  >;
  let qrCodeService: jest.Mocked<Pick<QrCodeService, 'generateVietQr'>>;
  let walletGateway: jest.Mocked<Pick<WalletGateway, 'emitWalletUpdate'>>;
  let configService: Pick<ConfigService, 'get' | 'getOrThrow'>;

  const fakeQueryRunner = {
    connect: jest.fn().mockResolvedValue(undefined),
    startTransaction: jest.fn().mockResolvedValue(undefined),
    commitTransaction: jest.fn().mockResolvedValue(undefined),
    rollbackTransaction: jest.fn().mockResolvedValue(undefined),
    release: jest.fn().mockResolvedValue(undefined),
    manager: {},
  };

  beforeEach(() => {
    jest.clearAllMocks();

    walletRepository = {
      findOrCreateByUserId: jest.fn(),
      lockByUserId: jest.fn(),
      lockById: jest.fn(),
      save: jest.fn(),
    };
    transactionRepository = {
      findBySepayTransactionId: jest.fn(),
      findPendingTopupByReferenceCode: jest.fn(),
      create: jest.fn(),
      createWithManager: jest.fn(),
      saveWithManager: jest.fn(),
      findByWalletIdPaginated: jest.fn(),
    };
    servicePackageRepository = { findActiveById: jest.fn() };
    qrCodeService = { generateVietQr: jest.fn() };
    walletGateway = { emitWalletUpdate: jest.fn() };
    configService = {
      get: jest.fn(),
      getOrThrow: jest.fn((key: string) => `env-${key}`),
    };

    const dataSource = {
      createQueryRunner: jest.fn(() => fakeQueryRunner),
    } as unknown as DataSource;

    service = new PaymentService(
      dataSource,
      walletRepository as unknown as WalletRepository,
      transactionRepository as unknown as TransactionRepository,
      servicePackageRepository as unknown as ServicePackageRepository,
      qrCodeService as unknown as QrCodeService,
      walletGateway as unknown as WalletGateway,
      configService as ConfigService,
    );
  });

  describe('createTopupRequest', () => {
    it('creates a PENDING topup transaction and returns a QR code with the reference code', async () => {
      const wallet = buildWallet();
      walletRepository.findOrCreateByUserId.mockResolvedValue(wallet);
      transactionRepository.create.mockImplementation((data) =>
        Promise.resolve(buildTransaction(data)),
      );
      qrCodeService.generateVietQr.mockResolvedValue({
        qrDataUrl: 'data:image/png;base64,fake',
        emvPayload: 'fake-payload',
      });

      const result = await service.createTopupRequest(wallet.userId, {
        amount: 50000,
      });

      expect(result.qrCode).toBe('data:image/png;base64,fake');
      expect(result.referenceCode).toMatch(/^UP[0-9A-Z]{8}$/);
      expect(transactionRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          walletId: wallet.id,
          type: TransactionType.TOPUP,
          status: TransactionStatus.PENDING,
        }),
      );
    });
  });

  describe('deductFromWallet (4.2 — trừ tiền checkout)', () => {
    it('deducts the amount and records a SUCCESS PARKING_FEE transaction when balance is sufficient', async () => {
      const wallet = buildWallet({ balance: '100000.00' });
      walletRepository.findOrCreateByUserId.mockResolvedValue(wallet);
      walletRepository.lockByUserId.mockResolvedValue(wallet);
      walletRepository.save.mockImplementation((_m, w) => Promise.resolve(w));
      transactionRepository.createWithManager.mockImplementation((_m, data) =>
        Promise.resolve(buildTransaction(data)),
      );

      await service.deductFromWallet(wallet.userId, 30000, 999);

      expect(wallet.balance).toBe('70000.00');
      expect(transactionRepository.createWithManager).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          type: TransactionType.PARKING_FEE,
          status: TransactionStatus.SUCCESS,
          amount: '30000.00',
          referenceCode: null,
        }),
      );
      expect(fakeQueryRunner.commitTransaction).toHaveBeenCalled();
      expect(walletGateway.emitWalletUpdate).toHaveBeenCalledWith(
        wallet.userId,
        wallet,
        expect.anything(),
      );
    });

    it('throws InsufficientBalanceException and leaves the wallet/transactions untouched when balance is too low', async () => {
      const wallet = buildWallet({ balance: '10000.00' });
      walletRepository.findOrCreateByUserId.mockResolvedValue(wallet);
      walletRepository.lockByUserId.mockResolvedValue(wallet);

      await expect(
        service.deductFromWallet(wallet.userId, 30000),
      ).rejects.toThrow(InsufficientBalanceException);

      expect(wallet.balance).toBe('10000.00');
      expect(walletRepository.save).not.toHaveBeenCalled();
      expect(transactionRepository.createWithManager).not.toHaveBeenCalled();
      expect(fakeQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(fakeQueryRunner.commitTransaction).not.toHaveBeenCalled();
      expect(walletGateway.emitWalletUpdate).not.toHaveBeenCalled();
    });
  });

  describe('purchasePackage (4.4)', () => {
    it('throws NotFoundException when the package does not exist or is inactive', async () => {
      servicePackageRepository.findActiveById.mockResolvedValue(null);

      await expect(service.purchasePackage(42, 999)).rejects.toThrow(
        NotFoundException,
      );
      expect(walletRepository.findOrCreateByUserId).not.toHaveBeenCalled();
    });

    it('debits the wallet for the package price and records a PACKAGE_PURCHASE transaction', async () => {
      const wallet = buildWallet({ balance: '900000.00' });
      const servicePackage = Object.assign(new ServicePackage(), {
        id: 1,
        name: 'Gói tháng - Xe máy',
        price: '150000.00',
        durationDays: 30,
        isActive: true,
        createdAt: new Date(),
      });
      servicePackageRepository.findActiveById.mockResolvedValue(servicePackage);
      walletRepository.findOrCreateByUserId.mockResolvedValue(wallet);
      walletRepository.lockByUserId.mockResolvedValue(wallet);
      walletRepository.save.mockImplementation((_m, w) => Promise.resolve(w));
      transactionRepository.createWithManager.mockImplementation((_m, data) =>
        Promise.resolve(buildTransaction(data)),
      );

      const result = await service.purchasePackage(
        wallet.userId,
        servicePackage.id,
      );

      expect(wallet.balance).toBe('750000.00');
      expect(result.type).toBe(TransactionType.PACKAGE_PURCHASE);
      expect(result.status).toBe(TransactionStatus.SUCCESS);
    });
  });

  describe('handleSepayWebhook (4.3)', () => {
    it('ignores outgoing transactions (transferType=out)', async () => {
      await service.handleSepayWebhook(
        buildWebhookPayload({ transferType: 'out' }),
      );
      expect(
        transactionRepository.findBySepayTransactionId,
      ).not.toHaveBeenCalled();
    });

    it('ignores a webhook whose sepayTransactionId was already processed (dedupe)', async () => {
      transactionRepository.findBySepayTransactionId.mockResolvedValue(
        buildTransaction({ status: TransactionStatus.SUCCESS }),
      );

      await service.handleSepayWebhook(buildWebhookPayload());

      expect(walletRepository.lockById).not.toHaveBeenCalled();
      expect(fakeQueryRunner.startTransaction).not.toHaveBeenCalled();
    });

    it('acks silently (no throw) when no reference code can be extracted from content', async () => {
      transactionRepository.findBySepayTransactionId.mockResolvedValue(null);

      await expect(
        service.handleSepayWebhook(
          buildWebhookPayload({ content: 'chuyen tien mua com trua' }),
        ),
      ).resolves.toBeUndefined();
      expect(
        transactionRepository.findPendingTopupByReferenceCode,
      ).not.toHaveBeenCalled();
    });

    it('acks silently when the reference code has no matching PENDING topup or the amount mismatches', async () => {
      transactionRepository.findBySepayTransactionId.mockResolvedValue(null);
      transactionRepository.findPendingTopupByReferenceCode.mockResolvedValue(
        buildTransaction({ amount: '999999.00' }), // amount mismatch vs. payload's 50000
      );

      await service.handleSepayWebhook(buildWebhookPayload());

      expect(walletRepository.lockById).not.toHaveBeenCalled();
    });

    it('credits the wallet and marks the transaction SUCCESS on a valid, matching webhook', async () => {
      const wallet = buildWallet({ balance: '20000.00' });
      const pendingTransaction = buildTransaction({ amount: '50000.00' });
      transactionRepository.findBySepayTransactionId.mockResolvedValue(null);
      transactionRepository.findPendingTopupByReferenceCode.mockResolvedValue(
        pendingTransaction,
      );
      walletRepository.lockById.mockResolvedValue(wallet);
      walletRepository.save.mockImplementation((_m, w) => Promise.resolve(w));
      transactionRepository.saveWithManager.mockImplementation((_m, t) =>
        Promise.resolve(t),
      );

      await service.handleSepayWebhook(buildWebhookPayload());

      expect(wallet.balance).toBe('70000.00');
      expect(pendingTransaction.status).toBe(TransactionStatus.SUCCESS);
      expect(pendingTransaction.sepayTransactionId).toBe('92704');
      expect(pendingTransaction.sepayRawPayload).toBeTruthy();
      expect(fakeQueryRunner.commitTransaction).toHaveBeenCalled();
      expect(walletGateway.emitWalletUpdate).toHaveBeenCalledWith(
        wallet.userId,
        wallet,
        pendingTransaction,
      );
    });

    it('never double-credits when the exact same webhook is delivered twice', async () => {
      const wallet = buildWallet({ balance: '20000.00' });
      const pendingTransaction = buildTransaction({ amount: '50000.00' });
      transactionRepository.findPendingTopupByReferenceCode.mockResolvedValue(
        pendingTransaction,
      );
      walletRepository.lockById.mockResolvedValue(wallet);
      walletRepository.save.mockImplementation((_m, w) => Promise.resolve(w));
      transactionRepository.saveWithManager.mockImplementation((_m, t) =>
        Promise.resolve(t),
      );

      transactionRepository.findBySepayTransactionId.mockResolvedValueOnce(
        null,
      );
      await service.handleSepayWebhook(buildWebhookPayload());
      expect(wallet.balance).toBe('70000.00');

      // Lần gửi lại thứ 2: transaction giờ đã SUCCESS nên findBySepayTransactionId phải "thấy" nó.
      transactionRepository.findBySepayTransactionId.mockResolvedValueOnce(
        pendingTransaction,
      );
      await service.handleSepayWebhook(buildWebhookPayload());

      expect(wallet.balance).toBe('70000.00'); // không cộng thêm lần nữa
      expect(walletRepository.save).toHaveBeenCalledTimes(1);
    });
  });
});
