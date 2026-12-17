import { ReputationService } from '../../reputation/feature/reputation.service';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, QueryFailedError } from 'typeorm';
import { USER_PACKAGE_SERVICE_PACKAGE_FK } from '../util/service-package-reference.util';
import { PaymentService } from './payment.service';
import { PAYMENT_POLICY } from '../util/payment-parameters.policy';
import { parseRuntimePolicy } from '../../system/util/runtime-parameter.policy';
import { WalletRepository } from '../data-access/wallet.repository';
import { TransactionRepository } from '../data-access/transaction.repository';
import { ServicePackageRepository } from '../data-access/service-package.repository';
import { UserPackageRepository } from '../data-access/user-package.repository';
import { PackageRefundRequestRepository } from '../data-access/package-refund-request.repository';
import { UserPackage } from '../data-access/user-package.entity';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { NotificationService } from '../../notification/feature/notification.service';
import { NotificationType } from '../../notification/util/notification.constants';
import { QrCodeService } from './qr-code.service';
import { WalletGateway } from './wallet.gateway';
import { VehicleCheckinService } from '../../vehicle-checkin/feature/vehicle-checkin.service';
import { Wallet } from '../data-access/wallet.entity';
import { Transaction } from '../data-access/transaction.entity';
import { ServicePackage } from '../data-access/service-package.entity';
import {
  RefundMethod,
  RefundRequestStatus,
  TransactionStatus,
  TransactionType,
} from '../util/payment.constants';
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
      | 'findPendingByReferenceCode'
      | 'findByReferenceCode'
      | 'create'
      | 'createWithManager'
      | 'saveWithManager'
      | 'findByWalletIdPaginated'
      | 'findByIdWithManager'
      | 'findPackagePurchaseNear'
    >
  >;
  let servicePackageRepository: jest.Mocked<
    Pick<ServicePackageRepository, 'findActiveById'>
  >;
  let userPackageRepository: jest.Mocked<
    Pick<
      UserPackageRepository,
      | 'existsActiveByUserId'
      | 'createWithManager'
      | 'findActiveByUserId'
      | 'findLatestWithManager'
      | 'setAutoRenewForActive'
      | 'findById'
      | 'findLatestByUserId'
      | 'lockById'
      | 'saveWithManager'
      | 'findCancellableWithManager'
      | 'countSessionsBetween'
      | 'hasVehicleInLot'
      | 'saveAllWithManager'
    >
  >;
  let packageRefundRequestRepository: jest.Mocked<
    Pick<PackageRefundRequestRepository, 'findByUserId' | 'saveWithManager'>
  >;
  let systemParametersService: jest.Mocked<
    Pick<SystemParametersService, 'getNumber' | 'getBoolean' | 'readPolicy'>
  >;
  let qrCodeService: jest.Mocked<Pick<QrCodeService, 'generateVietQr'>>;
  let walletGateway: jest.Mocked<Pick<WalletGateway, 'emitWalletUpdate'>>;
  let notificationService: jest.Mocked<Pick<NotificationService, 'send'>>;
  let vehicleCheckinService: jest.Mocked<
    Pick<
      VehicleCheckinService,
      'confirmSepayPayment' | 'hasUsedActivePackageBetween'
    >
  >;
  let configService: Pick<ConfigService, 'get' | 'getOrThrow'>;

  const fakeQueryRunner = {
    connect: jest.fn().mockResolvedValue(undefined),
    startTransaction: jest.fn().mockResolvedValue(undefined),
    commitTransaction: jest.fn().mockResolvedValue(undefined),
    rollbackTransaction: jest.fn().mockResolvedValue(undefined),
    release: jest.fn().mockResolvedValue(undefined),
    manager: { findOneBy: jest.fn() },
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
      findPendingByReferenceCode: jest.fn(),
      findByReferenceCode: jest.fn(),
      create: jest.fn(),
      createWithManager: jest.fn(),
      saveWithManager: jest.fn(),
      findByWalletIdPaginated: jest.fn(),
      findByIdWithManager: jest.fn(),
      findPackagePurchaseNear: jest.fn(),
    };
    servicePackageRepository = { findActiveById: jest.fn() };
    userPackageRepository = {
      existsActiveByUserId: jest.fn(),
      createWithManager: jest.fn(),
      findActiveByUserId: jest.fn(),
      findLatestWithManager: jest.fn(),
      setAutoRenewForActive: jest.fn(),
      findById: jest.fn(),
      findLatestByUserId: jest.fn(),
      lockById: jest.fn(),
      saveWithManager: jest.fn(),
      findCancellableWithManager: jest.fn(),
      countSessionsBetween: jest.fn(),
      hasVehicleInLot: jest.fn(),
      saveAllWithManager: jest.fn(),
    };
    packageRefundRequestRepository = {
      findByUserId: jest.fn(),
      saveWithManager: jest.fn((_manager, request) => Promise.resolve(request)),
    };
    systemParametersService = {
      readPolicy: jest
        .fn()
        .mockImplementation(async () =>
          parseRuntimePolicy(PAYMENT_POLICY, new Map()),
        ),
      getNumber: jest.fn().mockResolvedValue(48),
      getBoolean: jest.fn().mockResolvedValue(false),
    };
    qrCodeService = { generateVietQr: jest.fn() };
    walletGateway = { emitWalletUpdate: jest.fn() };
    vehicleCheckinService = {
      confirmSepayPayment: jest.fn().mockResolvedValue(false),
      hasUsedActivePackageBetween: jest.fn().mockResolvedValue(false),
    };
    notificationService = { send: jest.fn().mockResolvedValue(undefined) };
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
      userPackageRepository as unknown as UserPackageRepository,
      packageRefundRequestRepository as unknown as PackageRefundRequestRepository,
      qrCodeService as unknown as QrCodeService,
      walletGateway as unknown as WalletGateway,
      configService as ConfigService,
      systemParametersService as unknown as SystemParametersService,
      vehicleCheckinService as unknown as VehicleCheckinService,
      notificationService as unknown as NotificationService,
      {
        getBenefits: jest.fn().mockResolvedValue({ packageDiscountPercent: 0 }),
      } as unknown as ReputationService,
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

  describe('deductFromWallet (4.2 - trừ tiền checkout)', () => {
    it('deducts the amount and records a SUCCESS PARKING_FEE transaction when balance is sufficient', async () => {
      const wallet = buildWallet({ balance: '100000.00' });
      walletRepository.findOrCreateByUserId.mockResolvedValue(wallet);
      walletRepository.lockByUserId.mockResolvedValue(wallet);
      walletRepository.save.mockImplementation((_m, w) => Promise.resolve(w));
      transactionRepository.createWithManager.mockImplementation((_m, data) =>
        Promise.resolve(buildTransaction(data)),
      );

      await service.deductFromWallet(wallet.userId, 30000);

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

    it('onCommit (đóng phiên) chạy trong cùng transaction; nó lỗi thì rollback cả khoản trừ ví và không báo số dư mới', async () => {
      const wallet = buildWallet({ balance: '100000.00' });
      walletRepository.findOrCreateByUserId.mockResolvedValue(wallet);
      walletRepository.lockByUserId.mockResolvedValue(wallet);
      walletRepository.save.mockImplementation((_m, w) => Promise.resolve(w));
      transactionRepository.createWithManager.mockImplementation((_m, data) =>
        Promise.resolve(buildTransaction(data)),
      );
      const onCommit = jest
        .fn()
        .mockRejectedValue(new Error('phiên đã bị đóng'));

      await expect(
        service.deductFromWallet(wallet.userId, 30000, onCommit),
      ).rejects.toThrow('phiên đã bị đóng');

      expect(onCommit).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ amount: '30000.00' }),
      );
      expect(fakeQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(fakeQueryRunner.commitTransaction).not.toHaveBeenCalled();
      expect(walletGateway.emitWalletUpdate).not.toHaveBeenCalled();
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
      userPackageRepository.createWithManager.mockResolvedValue({} as never);

      const result = await service.purchasePackage(
        wallet.userId,
        servicePackage.id,
      );

      expect(wallet.balance).toBe('750000.00');
      expect(result.type).toBe(TransactionType.PACKAGE_PURCHASE);
      expect(result.status).toBe(TransactionStatus.SUCCESS);
    });

    it('tạo thêm 1 bản ghi UserPackage với expiresAt = purchasedAt + durationDays', async () => {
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
      userPackageRepository.createWithManager.mockResolvedValue({} as never);

      await service.purchasePackage(wallet.userId, servicePackage.id);

      expect(userPackageRepository.createWithManager).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          userId: wallet.userId,
          packageId: servicePackage.id,
        }),
      );
      const [, data] = userPackageRepository.createWithManager.mock.calls[0];
      expect(data.expiresAt).toBeInstanceOf(Date);
      expect((data.expiresAt as Date).getTime()).toBeGreaterThan(Date.now());
    });

    it('chốt số tiền thực trả và giao dịch mua vào bản ghi gói (căn cứ hoàn tiền khi hủy)', async () => {
      const wallet = buildWallet({ balance: '900000.00' });
      servicePackageRepository.findActiveById.mockResolvedValue(
        Object.assign(new ServicePackage(), {
          id: 1,
          name: 'Gói tháng',
          price: '150000.00',
          durationDays: 30,
          isActive: true,
        }),
      );
      walletRepository.findOrCreateByUserId.mockResolvedValue(wallet);
      walletRepository.lockByUserId.mockResolvedValue(wallet);
      walletRepository.save.mockImplementation((_m, w) => Promise.resolve(w));
      transactionRepository.createWithManager.mockImplementation((_m, data) =>
        Promise.resolve(buildTransaction({ ...data, id: 321 })),
      );
      userPackageRepository.createWithManager.mockResolvedValue({} as never);

      await service.purchasePackage(wallet.userId, 1);

      expect(userPackageRepository.createWithManager).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          pricePaid: '150000.00',
          purchaseTransactionId: 321,
        }),
      );
    });
  });

  describe('package deleted after catalog lookup', () => {
    const foreignKeyError = (constraint: string) =>
      new QueryFailedError(
        'INSERT INTO user_packages',
        [],
        Object.assign(new Error('missing package'), {
          code: '23503',
          constraint,
        }),
      );

    beforeEach(() => {
      const wallet = buildWallet();
      servicePackageRepository.findActiveById.mockResolvedValue(
        Object.assign(new ServicePackage(), {
          id: 1,
          name: 'Deleted package',
          price: '50000.00',
          durationDays: 30,
        }),
      );
      walletRepository.findOrCreateByUserId.mockResolvedValue(wallet);
      walletRepository.lockByUserId.mockResolvedValue(wallet);
      walletRepository.save.mockImplementation(
        async (_manager, value) => value,
      );
      transactionRepository.createWithManager.mockImplementation(
        async (_manager, value) => buildTransaction(value),
      );
      userPackageRepository.createWithManager.mockRejectedValue(
        foreignKeyError(USER_PACKAGE_SERVICE_PACKAGE_FK),
      );
    });

    it('returns 404 only after rolling back the debit and purchase transaction', async () => {
      await expect(service.purchasePackage(42, 1)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(fakeQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(fakeQueryRunner.commitTransaction).not.toHaveBeenCalled();
      expect(walletGateway.emitWalletUpdate).not.toHaveBeenCalled();
    });

    it('returns PACKAGE_UNAVAILABLE to auto-renew after rollback', async () => {
      await expect(service.autoRenewPackage(42, 1)).resolves.toEqual({
        status: 'PACKAGE_UNAVAILABLE',
      });
      expect(fakeQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(walletGateway.emitWalletUpdate).not.toHaveBeenCalled();
    });

    it('preserves unrelated foreign-key errors', async () => {
      const error = foreignKeyError('unrelated_fk');
      userPackageRepository.createWithManager.mockRejectedValue(error);
      await expect(service.purchasePackage(42, 1)).rejects.toBe(error);
      await expect(service.autoRenewPackage(42, 1)).rejects.toBe(error);
    });
  });

  describe('cộng dồn gói + tự gia hạn', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const servicePackage = () =>
      Object.assign(new ServicePackage(), {
        id: 1,
        name: 'Gói tháng',
        price: '50000.00',
        durationDays: 30,
        isActive: true,
      });

    // Ví đủ tiền, mọi bước ghi DB trả lại đúng dữ liệu truyền vào
    const arrangeWallet = (balance = '900000.00') => {
      const wallet = buildWallet({ balance });
      walletRepository.findOrCreateByUserId.mockResolvedValue(wallet);
      walletRepository.lockByUserId.mockResolvedValue(wallet);
      walletRepository.save.mockImplementation((_m, w) => Promise.resolve(w));
      transactionRepository.createWithManager.mockImplementation((_m, data) =>
        Promise.resolve(buildTransaction(data)),
      );
      userPackageRepository.createWithManager.mockImplementation((_m, data) =>
        Promise.resolve(Object.assign(new UserPackage(), data)),
      );
      return wallet;
    };

    it('còn gói: gói mới bắt đầu từ hạn gói cũ, không chồng thời gian', async () => {
      const wallet = arrangeWallet();
      const oldExpiry = new Date(Date.now() + 10 * DAY);
      servicePackageRepository.findActiveById.mockResolvedValue(
        servicePackage(),
      );
      userPackageRepository.findLatestWithManager.mockResolvedValue(
        Object.assign(new UserPackage(), {
          expiresAt: oldExpiry,
          autoRenew: true,
        }),
      );

      await service.purchasePackage(wallet.userId, 1);

      const [, data] = userPackageRepository.createWithManager.mock.calls[0];
      expect((data.startsAt as Date).getTime()).toBe(oldExpiry.getTime());
      expect(
        (data.expiresAt as Date).getTime() - oldExpiry.getTime(),
      ).toBeGreaterThanOrEqual(
        30 * DAY - 60 * 60 * 1000, // chênh tối đa 1 giờ khi qua mốc đổi giờ
      );
    });

    it('gói cũ đã hết: bắt đầu ngay, và giữ lựa chọn tắt tự gia hạn của user', async () => {
      const wallet = arrangeWallet();
      servicePackageRepository.findActiveById.mockResolvedValue(
        servicePackage(),
      );
      userPackageRepository.findLatestWithManager.mockResolvedValue(
        Object.assign(new UserPackage(), {
          expiresAt: new Date(Date.now() - DAY),
          autoRenew: false,
        }),
      );

      await service.purchasePackage(wallet.userId, 1);

      const [, data] = userPackageRepository.createWithManager.mock.calls[0];
      expect(
        Math.abs((data.startsAt as Date).getTime() - Date.now()),
      ).toBeLessThan(5_000);
      expect(data.autoRenew).toBe(false);
    });

    it('autoRenewPackage: gói ngừng bán -> PACKAGE_UNAVAILABLE, không trừ ví', async () => {
      servicePackageRepository.findActiveById.mockResolvedValue(null);

      await expect(service.autoRenewPackage(42, 1)).resolves.toEqual({
        status: 'PACKAGE_UNAVAILABLE',
      });
      expect(walletRepository.lockByUserId).not.toHaveBeenCalled();
    });

    it('autoRenewPackage: ví không đủ -> INSUFFICIENT_BALANCE, không throw', async () => {
      arrangeWallet('1000.00');
      servicePackageRepository.findActiveById.mockResolvedValue(
        servicePackage(),
      );

      await expect(service.autoRenewPackage(42, 1)).resolves.toMatchObject({
        status: 'INSUFFICIENT_BALANCE',
        price: '50000.00',
      });
      expect(userPackageRepository.createWithManager).not.toHaveBeenCalled();
    });

    it('autoRenewPackage: ví đủ -> RENEWED kèm hạn mới', async () => {
      arrangeWallet();
      servicePackageRepository.findActiveById.mockResolvedValue(
        servicePackage(),
      );

      const result = await service.autoRenewPackage(42, 1);

      expect(result.status).toBe('RENEWED');
      expect(userPackageRepository.createWithManager).toHaveBeenCalledTimes(1);
    });

    it('setAutoRenew: không còn gói nào -> NotFoundException', async () => {
      userPackageRepository.setAutoRenewForActive.mockResolvedValue(0);

      await expect(service.setAutoRenew(42, false)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('getActivePackage: chỉ cho gia hạn khi còn <= 2 ngày', async () => {
      const record = (days: number) =>
        Object.assign(new UserPackage(), {
          packageId: 1,
          expiresAt: new Date(Date.now() + days * DAY - 60_000),
          autoRenew: true,
          servicePackage: { name: 'Gói tháng' },
        });

      userPackageRepository.findActiveByUserId.mockResolvedValue([record(2)]);
      await expect(service.getActivePackage(42)).resolves.toMatchObject({
        daysLeft: 2,
        renewable: true,
        autoRenew: true,
      });

      userPackageRepository.findActiveByUserId.mockResolvedValue([record(5)]);
      await expect(service.getActivePackage(42)).resolves.toMatchObject({
        daysLeft: 5,
        renewable: false,
      });
    });
  });

  describe('devSimulateTransfer (trang Test nạp tiền)', () => {
    it('không có yêu cầu nạp: NotFoundException', async () => {
      transactionRepository.findByReferenceCode.mockResolvedValue(null);
      await expect(
        service.devSimulateTransfer('UPXXXXXXXX', {}),
      ).rejects.toThrow(NotFoundException);
    });

    it('chuyển lệch tiền: đi qua webhook thật, giao dịch vẫn PENDING, ví không đổi', async () => {
      const pending = buildTransaction({ amount: '50000.00' });
      transactionRepository.findByReferenceCode.mockResolvedValue(pending);
      transactionRepository.findBySepayTransactionId.mockResolvedValue(null);
      transactionRepository.findPendingByReferenceCode.mockResolvedValue(
        pending,
      );
      vehicleCheckinService.confirmSepayPayment.mockResolvedValue(false);

      const result = await service.devSimulateTransfer(pending.referenceCode!, {
        transferAmount: 10000,
      });

      expect(result.transferAmount).toBe(10000);
      expect(result.transaction?.status).toBe(TransactionStatus.PENDING);
      expect(walletRepository.lockById).not.toHaveBeenCalled();
    });

    it('gửi lại cùng sepayTransactionId: webhook bị coi là trùng, không cộng lần 2', async () => {
      const done = buildTransaction({ status: TransactionStatus.SUCCESS });
      transactionRepository.findByReferenceCode.mockResolvedValue(done);
      transactionRepository.findBySepayTransactionId.mockResolvedValue(done);

      const result = await service.devSimulateTransfer(done.referenceCode!, {
        sepayTransactionId: 92704,
      });

      expect(result.sepayTransactionId).toBe(92704);
      expect(walletRepository.lockById).not.toHaveBeenCalled();
    });
  });

  describe('hasActivePackage', () => {
    it('trả về true khi user còn ít nhất 1 gói chưa hết hạn', async () => {
      userPackageRepository.existsActiveByUserId.mockResolvedValue(true);
      await expect(service.hasActivePackage(42)).resolves.toBe(true);
    });

    it('trả về false khi user không có gói nào còn hiệu lực', async () => {
      userPackageRepository.existsActiveByUserId.mockResolvedValue(false);
      await expect(service.hasActivePackage(42)).resolves.toBe(false);
    });
  });

  describe('generateParkingFeeQr', () => {
    it('sinh QR dùng cấu hình ngân hàng + referenceCode truyền vào, không tạo Wallet/Transaction', async () => {
      qrCodeService.generateVietQr.mockResolvedValue({
        qrDataUrl: 'data:image/png;base64,fake',
        emvPayload: 'fake-payload',
      });

      const result = await service.generateParkingFeeQr(15000, 'UP7K9QXZ2B');

      expect(qrCodeService.generateVietQr).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 15000, addInfo: 'UP7K9QXZ2B' }),
      );
      expect(result.qrDataUrl).toBe('data:image/png;base64,fake');
      expect(walletRepository.findOrCreateByUserId).not.toHaveBeenCalled();
      expect(transactionRepository.create).not.toHaveBeenCalled();
    });
  });

  describe('recordUnpaidParkingFee', () => {
    it('tạo 1 Transaction PENDING gắn với ví, KHÔNG trừ balance', async () => {
      const wallet = buildWallet({ balance: '5000.00' });
      walletRepository.findOrCreateByUserId.mockResolvedValue(wallet);
      transactionRepository.create.mockImplementation((data) =>
        Promise.resolve(buildTransaction(data)),
      );

      await service.recordUnpaidParkingFee(wallet.userId, 15000);

      expect(transactionRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          walletId: wallet.id,
          amount: '15000.00',
          type: TransactionType.PARKING_FEE,
          status: TransactionStatus.PENDING,
        }),
      );
      expect(wallet.balance).toBe('5000.00'); // không đổi
    });

    it('có onCommit: ghi nợ bằng manager của transaction rồi mới đóng phiên trong cùng transaction', async () => {
      const wallet = buildWallet({ balance: '5000.00' });
      walletRepository.findOrCreateByUserId.mockResolvedValue(wallet);
      transactionRepository.createWithManager.mockImplementation((_m, data) =>
        Promise.resolve(buildTransaction({ ...data, id: 88 })),
      );
      const onCommit = jest.fn().mockResolvedValue(undefined);

      const result = await service.recordUnpaidParkingFee(
        wallet.userId,
        15000,
        onCommit,
      );

      expect(transactionRepository.create).not.toHaveBeenCalled();
      expect(onCommit).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ id: 88, status: TransactionStatus.PENDING }),
      );
      expect(fakeQueryRunner.commitTransaction).toHaveBeenCalled();
      expect(result.id).toBe(88);
    });
  });

  describe('getActivePackage', () => {
    it('không còn gói hiệu lực: trả null', async () => {
      userPackageRepository.findActiveByUserId.mockResolvedValue([]);
      await expect(service.getActivePackage(1)).resolves.toBeNull();
    });

    it('nhiều gói chồng nhau: lấy gói hạn xa nhất, đếm đủ số gói, làm tròn lên số ngày', async () => {
      const in36Hours = new Date(Date.now() + 36 * 60 * 60 * 1000);
      userPackageRepository.findActiveByUserId.mockResolvedValue([
        Object.assign(new UserPackage(), {
          packageId: 2,
          purchasedAt: new Date(),
          expiresAt: in36Hours,
          servicePackage: { name: 'Gói học kỳ' },
        }),
        Object.assign(new UserPackage(), {
          packageId: 1,
          purchasedAt: new Date(),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        }),
      ]);

      const result = await service.getActivePackage(1);

      expect(result).toMatchObject({
        packageId: 2,
        name: 'Gói học kỳ',
        daysLeft: 2,
        activeCount: 2,
      });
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
        transactionRepository.findPendingByReferenceCode,
      ).not.toHaveBeenCalled();
    });

    it('acks silently when the reference code has no matching PENDING topup or the amount mismatches, and no ParkingSession claims it either', async () => {
      transactionRepository.findBySepayTransactionId.mockResolvedValue(null);
      transactionRepository.findPendingByReferenceCode.mockResolvedValue(
        buildTransaction({ amount: '999999.00' }), // amount mismatch vs. payload's 50000
      );
      vehicleCheckinService.confirmSepayPayment.mockResolvedValue(false);

      await service.handleSepayWebhook(buildWebhookPayload());

      expect(walletRepository.lockById).not.toHaveBeenCalled();
    });

    it('falls back to VehicleCheckinService.confirmSepayPayment when no TOPUP matches (checkout QR khách vãng lai)', async () => {
      transactionRepository.findBySepayTransactionId.mockResolvedValue(null);
      transactionRepository.findPendingByReferenceCode.mockResolvedValue(null);
      vehicleCheckinService.confirmSepayPayment.mockResolvedValue(true);

      const payload = buildWebhookPayload({
        content: 'NGUYEN VAN A chuyen tien UPABCDEFGH',
        transferAmount: 50000,
      });
      await service.handleSepayWebhook(payload);

      expect(vehicleCheckinService.confirmSepayPayment).toHaveBeenCalledWith(
        'UPABCDEFGH',
        50000,
        payload,
      );
      expect(walletRepository.lockById).not.toHaveBeenCalled();
    });

    it('credits the wallet and marks the transaction SUCCESS on a valid, matching webhook', async () => {
      const wallet = buildWallet({ balance: '20000.00' });
      const pendingTransaction = buildTransaction({ amount: '50000.00' });
      transactionRepository.findBySepayTransactionId.mockResolvedValue(null);
      transactionRepository.findPendingByReferenceCode.mockResolvedValue(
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

    it('nạp thành công: gửi thông báo PAYMENT_TOPUP_SUCCESS kèm số dư mới', async () => {
      const wallet = buildWallet({ balance: '20000.00' });
      transactionRepository.findBySepayTransactionId.mockResolvedValue(null);
      transactionRepository.findPendingByReferenceCode.mockResolvedValue(
        buildTransaction({ amount: '50000.00' }),
      );
      walletRepository.lockById.mockResolvedValue(wallet);
      walletRepository.save.mockImplementation((_m, w) => Promise.resolve(w));
      transactionRepository.saveWithManager.mockImplementation((_m, t) =>
        Promise.resolve(t),
      );

      await service.handleSepayWebhook(buildWebhookPayload());

      expect(notificationService.send).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: wallet.userId,
          type: NotificationType.PAYMENT_TOPUP_SUCCESS,
          body: expect.stringContaining('70.000đ') as unknown,
        }),
      );
    });

    it('never double-credits when the exact same webhook is delivered twice', async () => {
      const wallet = buildWallet({ balance: '20000.00' });
      const pendingTransaction = buildTransaction({ amount: '50000.00' });
      transactionRepository.findPendingByReferenceCode.mockResolvedValue(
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

  describe('hoàn tiền gói vào ví', () => {
    const DAY_MS = 24 * 60 * 60 * 1000;
    const HOUR_MS = 60 * 60 * 1000;
    const input = { refundMethod: RefundMethod.WALLET };

    const buildUserPackage = (overrides: Partial<UserPackage> = {}) =>
      Object.assign(new UserPackage(), {
        id: 10,
        userId: 42,
        packageId: 1,
        purchasedAt: new Date(Date.now() - HOUR_MS),
        startsAt: new Date(Date.now() - HOUR_MS),
        expiresAt: new Date(Date.now() + 30 * DAY_MS),
        refundedAt: null,
        autoRenew: true,
        servicePackage: Object.assign(new ServicePackage(), {
          id: 1,
          name: 'Gói tháng',
          price: '50000.00',
        }),
        ...overrides,
      });

    function arrange(userPackage = buildUserPackage()) {
      const wallet = buildWallet({ balance: '10000.00' });
      userPackageRepository.findById.mockResolvedValue(userPackage);
      userPackageRepository.lockById.mockResolvedValue(userPackage);
      userPackageRepository.findLatestByUserId.mockResolvedValue(userPackage);
      userPackageRepository.saveWithManager.mockImplementation((_manager, p) =>
        Promise.resolve(p),
      );
      walletRepository.lockByUserId.mockResolvedValue(wallet);
      walletRepository.save.mockImplementation((_manager, w) =>
        Promise.resolve(w),
      );
      transactionRepository.createWithManager.mockImplementation(
        (_manager, data) => Promise.resolve(buildTransaction(data)),
      );
      fakeQueryRunner.manager.findOneBy.mockResolvedValue(
        userPackage.servicePackage,
      );
      return { userPackage, wallet };
    }

    it('gói không tồn tại hoặc thuộc user khác -> 404', async () => {
      userPackageRepository.findById.mockResolvedValue(null);
      await expect(
        service.checkPackageRefundEligibility(42, 10),
      ).rejects.toThrow(NotFoundException);
      userPackageRepository.findById.mockResolvedValue(
        buildUserPackage({ userId: 99 }),
      );
      await expect(
        service.checkPackageRefundEligibility(42, 10),
      ).rejects.toThrow(NotFoundException);
    });

    it('quá 48 giờ -> không đủ điều kiện', async () => {
      arrange(
        buildUserPackage({ purchasedAt: new Date(Date.now() - 49 * HOUR_MS) }),
      );
      await expect(
        service.checkPackageRefundEligibility(42, 10),
      ).resolves.toMatchObject({
        eligible: false,
        reason: 'Đã quá thời hạn cho phép hoàn tiền gói này',
      });
    });

    it('gói đã dùng bị chặn theo cấu hình', async () => {
      arrange();
      vehicleCheckinService.hasUsedActivePackageBetween.mockResolvedValue(true);
      await expect(
        service.checkPackageRefundEligibility(42, 10),
      ).resolves.toMatchObject({
        eligible: false,
        reason: 'Gói này đã được sử dụng nên không thể hoàn tiền',
      });
    });

    it('config cho phép gói đã dùng -> không cần kiểm tra checkout', async () => {
      arrange();
      systemParametersService.getBoolean.mockResolvedValue(true);
      await expect(
        service.checkPackageRefundEligibility(42, 10),
      ).resolves.toMatchObject({ eligible: true });
      expect(
        vehicleCheckinService.hasUsedActivePackageBetween,
      ).not.toHaveBeenCalled();
    });

    it('chỉ lần mua mới nhất được hoàn', async () => {
      arrange();
      userPackageRepository.findLatestByUserId.mockResolvedValue(
        buildUserPackage({ id: 11 }),
      );
      await expect(
        service.checkPackageRefundEligibility(42, 10),
      ).resolves.toMatchObject({
        eligible: false,
        reason:
          'Chỉ gói mới nhất bạn đã mua mới được hoàn tiền (đã có gói khác mua sau gói này)',
      });
    });

    it('trả số tiền và hạn cho gói hợp lệ', async () => {
      const { userPackage } = arrange();
      await expect(
        service.checkPackageRefundEligibility(42, 10),
      ).resolves.toEqual({
        eligible: true,
        reason: undefined,
        amount: 50000,
        deadline: new Date(userPackage.purchasedAt.getTime() + 48 * HOUR_MS),
      });
    });

    it('cộng đúng ví, ghi REFUND, tắt gia hạn và vô hiệu gói trong cùng transaction', async () => {
      const { userPackage, wallet } = arrange();
      const result = await service.requestPackageRefund(42, 10, input);
      expect(wallet.balance).toBe('60000.00');
      expect(result).toMatchObject({
        userId: 42,
        userPackageId: 10,
        amount: 50000,
        refundMethod: RefundMethod.WALLET,
        status: RefundRequestStatus.COMPLETED,
      });
      expect(userPackage.refundedAt).toBeInstanceOf(Date);
      expect(userPackage.autoRenew).toBe(false);
      expect(walletRepository.lockByUserId).toHaveBeenCalledWith(
        fakeQueryRunner.manager,
        42,
      );
      expect(userPackageRepository.lockById).toHaveBeenCalledWith(
        fakeQueryRunner.manager,
        10,
        42,
      );
      expect(
        walletRepository.lockByUserId.mock.invocationCallOrder[0],
      ).toBeLessThan(
        userPackageRepository.lockById.mock.invocationCallOrder[0],
      );
      expect(userPackageRepository.findLatestByUserId).toHaveBeenCalledWith(
        42,
        fakeQueryRunner.manager,
      );
      expect(
        vehicleCheckinService.hasUsedActivePackageBetween,
      ).toHaveBeenCalledWith(
        42,
        userPackage.startsAt,
        userPackage.expiresAt,
        fakeQueryRunner.manager,
      );
      expect(transactionRepository.createWithManager).toHaveBeenCalledWith(
        fakeQueryRunner.manager,
        expect.objectContaining({
          userId: 42,
          walletId: wallet.id,
          type: TransactionType.REFUND,
          status: TransactionStatus.SUCCESS,
          method: 'wallet',
          amount: '50000.00',
          referenceCode: null,
        }),
      );
      expect(userPackageRepository.saveWithManager).toHaveBeenCalledWith(
        fakeQueryRunner.manager,
        userPackage,
      );
      expect(
        packageRefundRequestRepository.saveWithManager,
      ).toHaveBeenCalledWith(
        fakeQueryRunner.manager,
        expect.objectContaining({ transactionId: expect.any(Number) }),
      );
      expect(
        fakeQueryRunner.commitTransaction.mock.invocationCallOrder[0],
      ).toBeLessThan(
        walletGateway.emitWalletUpdate.mock.invocationCallOrder[0],
      );
      expect(qrCodeService.generateVietQr).not.toHaveBeenCalled();
    });

    it.each(['SEPAY_BANK_TRANSFER', 'LINKED_BANK_ACCOUNT'])(
      'từ chối phương thức %s',
      async (method) => {
        await expect(
          service.requestPackageRefund(42, 10, {
            refundMethod: method as RefundMethod,
          }),
        ).rejects.toThrow(BadRequestException);
        expect(walletRepository.lockByUserId).not.toHaveBeenCalled();
        expect(
          packageRefundRequestRepository.saveWithManager,
        ).not.toHaveBeenCalled();
      },
    );

    it('không nhận gói của người khác sau khi khóa', async () => {
      arrange();
      userPackageRepository.lockById.mockResolvedValue(null);
      await expect(service.requestPackageRefund(42, 10, input)).rejects.toThrow(
        NotFoundException,
      );
      expect(walletRepository.save).not.toHaveBeenCalled();
    });

    it('request lặp không cộng tiền lần hai', async () => {
      const { wallet } = arrange();
      await service.requestPackageRefund(42, 10, input);
      await expect(service.requestPackageRefund(42, 10, input)).rejects.toThrow(
        UnprocessableEntityException,
      );
      expect(wallet.balance).toBe('60000.00');
      expect(transactionRepository.createWithManager).toHaveBeenCalledTimes(1);
    });

    it('kiểm tra lại hạn trong transaction, không ghi tiền nếu hết hạn', async () => {
      arrange(
        buildUserPackage({ purchasedAt: new Date(Date.now() - 49 * HOUR_MS) }),
      );
      await expect(service.requestPackageRefund(42, 10, input)).rejects.toThrow(
        UnprocessableEntityException,
      );
      expect(walletRepository.save).not.toHaveBeenCalled();
      expect(fakeQueryRunner.rollbackTransaction).toHaveBeenCalled();
    });

    it('lưu lịch sử lỗi -> rollback, không commit hoặc phát socket', async () => {
      arrange();
      packageRefundRequestRepository.saveWithManager.mockRejectedValueOnce(
        new Error('save failed'),
      );
      await expect(service.requestPackageRefund(42, 10, input)).rejects.toThrow(
        'save failed',
      );
      expect(fakeQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(fakeQueryRunner.commitTransaction).not.toHaveBeenCalled();
      expect(walletGateway.emitWalletUpdate).not.toHaveBeenCalled();
    });

    it('socket lỗi sau commit không làm request hoàn tiền thất bại', async () => {
      arrange();
      walletGateway.emitWalletUpdate.mockImplementationOnce(() => {
        throw new Error('socket failed');
      });
      await expect(
        service.requestPackageRefund(42, 10, input),
      ).resolves.toMatchObject({
        status: RefundRequestStatus.COMPLETED,
      });
      expect(fakeQueryRunner.commitTransaction).toHaveBeenCalledTimes(1);
      expect(fakeQueryRunner.rollbackTransaction).not.toHaveBeenCalled();
    });
  });

  describe('dynamic payment policy', () => {
    const defaults = () => parseRuntimePolicy(PAYMENT_POLICY, new Map());
    it('rejects amounts outside configured bounds before creating a wallet or transaction', async () => {
      systemParametersService.readPolicy.mockResolvedValue({
        ...defaults(),
        minTopupAmount: 20000,
        maxTopupAmount: 40000,
      });
      await expect(
        service.createTopupRequest(42, { amount: 19999 }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.createTopupRequest(42, { amount: 40001 }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(walletRepository.findOrCreateByUserId).not.toHaveBeenCalled();
      expect(transactionRepository.create).not.toHaveBeenCalled();
    });
    it.each([5000, 60000000])(
      'accepts configured valid amount %i beyond the former DTO limits',
      async (amount) => {
        systemParametersService.readPolicy.mockResolvedValue({
          ...defaults(),
          minTopupAmount: 5000,
          maxTopupAmount: 60000000,
        });
        walletRepository.findOrCreateByUserId.mockResolvedValue(buildWallet());
        transactionRepository.create.mockResolvedValue(buildTransaction());
        qrCodeService.generateVietQr.mockResolvedValue({
          qrDataUrl: 'data:image/png;base64,test',
          emvPayload: 'test',
        });
        await expect(
          service.createTopupRequest(42, { amount }),
        ).resolves.toMatchObject({ amount });
        expect(qrCodeService.generateVietQr).toHaveBeenCalledWith(
          expect.objectContaining({ amount }),
        );
      },
    );
    it('uses the configured renewal window in the actual active-package response', async () => {
      userPackageRepository.findActiveByUserId.mockResolvedValue([
        Object.assign(new UserPackage(), {
          id: 1,
          packageId: 7,
          expiresAt: new Date(Date.now() + 4 * 86400000),
          purchasedAt: new Date(),
          autoRenew: true,
        }),
      ]);
      systemParametersService.readPolicy.mockResolvedValue({
        ...defaults(),
        renewWindowDays: 5,
      });
      await expect(service.getActivePackage(42)).resolves.toMatchObject({
        renewable: true,
      });
      systemParametersService.readPolicy.mockResolvedValue({
        ...defaults(),
        renewWindowDays: 2,
      });
      await expect(service.getActivePackage(42)).resolves.toMatchObject({
        renewable: false,
      });
    });
  });
});
