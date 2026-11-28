import { ReputationService } from '../src/modules/reputation/feature/reputation.service';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { User } from '../src/modules/auth/data-access/user.entity';
import { Wallet } from '../src/modules/payment/data-access/wallet.entity';
import { Transaction } from '../src/modules/payment/data-access/transaction.entity';
import { ServicePackage } from '../src/modules/payment/data-access/service-package.entity';
import { UserPackage } from '../src/modules/payment/data-access/user-package.entity';
import { PackageRefundRequest } from '../src/modules/payment/data-access/package-refund-request.entity';
import { WalletRepository } from '../src/modules/payment/data-access/wallet.repository';
import { TransactionRepository } from '../src/modules/payment/data-access/transaction.repository';
import { ServicePackageRepository } from '../src/modules/payment/data-access/service-package.repository';
import { UserPackageRepository } from '../src/modules/payment/data-access/user-package.repository';
import { PackageRefundRequestRepository } from '../src/modules/payment/data-access/package-refund-request.repository';
import { PaymentController } from '../src/modules/payment/feature/payment.controller';
import { PaymentService } from '../src/modules/payment/feature/payment.service';
import { QrCodeService } from '../src/modules/payment/feature/qr-code.service';
import { WalletGateway } from '../src/modules/payment/feature/wallet.gateway';
import { NotificationService } from '../src/modules/notification/feature/notification.service';
import { SystemParametersService } from '../src/modules/system/feature/parameters/system-parameters.service';
import { SystemParameterRepository } from '../src/modules/system/data-access/system-parameter.repository';
import { SystemParameterEntity } from '../src/modules/system/data-access/system-parameter.entity';
import type { SystemService } from '../src/modules/system/feature/system/system.service';
import { VehicleCheckinService } from '../src/modules/vehicle-checkin/feature/vehicle-checkin.service';
import { VehicleCheckinRepository } from '../src/modules/vehicle-checkin/data-access/vehicle-checkin.repository';
import { Vehicle } from '../src/modules/vehicle-checkin/data-access/vehicle.entity';
import { ParkingSession } from '../src/modules/vehicle-checkin/data-access/parking-session.entity';
import { RfidCard } from '../src/modules/vehicle-checkin/data-access/rfid-card.entity';
import { CameraConfig } from '../src/modules/vehicle-checkin/data-access/camera-config.entity';
import { Gate } from '../src/modules/vehicle-checkin/data-access/gate.entity';
import { SeedPackageRefundParameters1770000000025 } from '../src/database/migrations/1770000000025-SeedPackageRefundParameters';
import { AddRefundedAtToUserPackages1770000000026 } from '../src/database/migrations/1770000000026-AddRefundedAtToUserPackages';
import { CreatePackageRefundTables1770000000027 } from '../src/database/migrations/1770000000027-CreatePackageRefundTables';

// Opt in with a disposable, local PostgreSQL database. Never fall back to the app's .env.
const databaseUrl = process.env.PACKAGE_REFUND_TEST_DATABASE_URL;
const describePostgres = databaseUrl ? describe : describe.skip;

describePostgres('Package wallet refunds (PostgreSQL + HTTP)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let service: PaymentService;
  let packages: UserPackageRepository;
  let refunds: PackageRefundRequestRepository;
  let userId: number;
  let userPackage: UserPackage;
  let servicePackage: ServicePackage;
  let sequence = 0;
  const runId = Date.now();
  const fixturePackageName = 'Refund test package ' + runId;
  const gateway = { emitWalletUpdate: jest.fn() };
  const qr = { generateVietQr: jest.fn() };
  const walletInput = { refundMethod: 'WALLET' };
  const refundUrl = () =>
    '/payment/packages/' + userPackage.id + '/refund-request';

  beforeAll(async () => {
    const url = new URL(databaseUrl!);
    if (
      !['localhost', '127.0.0.1'].includes(url.hostname) ||
      url.pathname !== '/unipark_refund_test'
    ) {
      throw new Error(
        'Use a disposable local database named unipark_refund_test',
      );
    }
    dataSource = new DataSource({
      type: 'postgres',
      url: databaseUrl,
      entities: [join(__dirname, '../src/**/*.entity.ts')],
      synchronize: false,
      // Proves refund uses one connection, including its runtime policy reads.
      extra: { max: 1 },
    });
    await dataSource.initialize();
    await dataSource.synchronize();
    packages = new UserPackageRepository(dataSource.getRepository(UserPackage));
    refunds = new PackageRefundRequestRepository(
      dataSource.getRepository(PackageRefundRequest),
    );
    const checkins = new VehicleCheckinRepository(
      dataSource.getRepository(Vehicle),
      dataSource.getRepository(ParkingSession),
      dataSource.getRepository(RfidCard),
      dataSource.getRepository(CameraConfig),
      dataSource.getRepository(Gate),
    );
    service = new PaymentService(
      dataSource,
      new WalletRepository(dataSource.getRepository(Wallet)),
      new TransactionRepository(dataSource.getRepository(Transaction)),
      new ServicePackageRepository(dataSource.getRepository(ServicePackage)),
      packages,
      refunds,
      qr as unknown as QrCodeService,
      gateway as unknown as WalletGateway,
      new ConfigService(),
      new SystemParametersService(
        new SystemParameterRepository(
          dataSource.getRepository(SystemParameterEntity),
        ),
        {} as SystemService,
      ),
      {
        hasUsedActivePackageBetween:
          checkins.existsActivePackageCheckoutBetween.bind(checkins),
      } as unknown as VehicleCheckinService,
      {} as NotificationService,
      {
        getBenefits: async () => ({ packageDiscountPercent: 0 }),
      } as unknown as ReputationService,
    );
    const module = await Test.createTestingModule({
      controllers: [PaymentController],
      providers: [{ provide: PaymentService, useValue: service }],
    }).compile();
    app = module.createNestApplication();
    // Authentication itself is covered by auth e2e; this harness supplies its resulting identity.
    app.use(
      (req: { user: { userId: number } }, _res: unknown, next: () => void) => {
        req.user = { userId };
        next();
      },
    );
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
  }, 60000);

  beforeEach(async () => {
    gateway.emitWalletUpdate.mockClear();
    qr.generateVietQr.mockClear();
    const user = await dataSource.getRepository(User).save({
      email: 'refund-' + runId + '-' + ++sequence + '@test.local',
      pwdHash: 'test-only',
    });
    userId = user.id;
    await dataSource
      .getRepository(Wallet)
      .save({ userId, balance: '10000.00' });
    servicePackage = await dataSource.getRepository(ServicePackage).save({
      name: fixturePackageName,
      price: '50000.00',
      durationDays: 30,
    });
    userPackage = await dataSource.getRepository(UserPackage).save({
      userId,
      packageId: servicePackage.id,
      startsAt: new Date(),
      expiresAt: new Date(Date.now() + 30 * 86400000),
      autoRenew: true,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    expect(qr.generateVietQr).not.toHaveBeenCalled();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (dataSource?.isInitialized) {
      // Only this suite's fixtures; no shared table truncation or schema deletion.
      const users = await dataSource.query(
        'SELECT id FROM users WHERE email LIKE $1',
        ['refund-' + runId + '-%@test.local'],
      );
      for (const user of users)
        await dataSource.getRepository(User).delete(user.id);
      await dataSource
        .getRepository(ServicePackage)
        .delete({ name: fixturePackageName });
      await dataSource.destroy();
    }
  });

  it('runs the refund migrations down/up and creates only wallet refund history', async () => {
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    try {
      const migrations = [
        new SeedPackageRefundParameters1770000000025(),
        new AddRefundedAtToUserPackages1770000000026(),
        new CreatePackageRefundTables1770000000027(),
      ];
      for (const migration of [...migrations].reverse())
        await migration.down(runner);
      expect(await runner.hasTable('package_refund_requests')).toBe(false);
      expect(await runner.hasColumn('user_packages', 'refunded_at')).toBe(
        false,
      );
      for (const migration of migrations) await migration.up(runner);
      expect(await runner.hasTable('user_bank_accounts')).toBe(false);
      const table = await runner.getTable('package_refund_requests');
      expect(
        table!.columns.some((column) =>
          column.name.startsWith('destination_bank'),
        ),
      ).toBe(false);
      expect(
        table!.uniques.some((unique) =>
          unique.columnNames.includes('user_package_id'),
        ),
      ).toBe(true);
      const parameters = await runner.query(
        "SELECT tag, value FROM system_parameters WHERE tag LIKE 'PACKAGE_REFUND_%' ORDER BY tag",
      );
      expect(parameters).toEqual([
        { tag: 'PACKAGE_REFUND_ALLOW_IF_USED', value: 'false' },
        { tag: 'PACKAGE_REFUND_WINDOW_HOURS', value: '48' },
      ]);
    } finally {
      await runner.release();
    }
  });

  it.each(['SEPAY_BANK_TRANSFER', 'LINKED_BANK_ACCOUNT', undefined])(
    'rejects %s with 400',
    async (refundMethod) => {
      await request(app.getHttpServer())
        .post(refundUrl())
        .send({ refundMethod })
        .expect(400);
      expect(
        await dataSource.getRepository(Wallet).findOneByOrFail({ userId }),
      ).toMatchObject({ balance: '10000.00' });
      expect(await refunds.findByUserId(userId)).toHaveLength(0);
    },
  );

  it('ignores client amounts and destinations and credits only the authenticated wallet', async () => {
    const other = await dataSource.getRepository(User).save({
      email: 'refund-' + runId + '-' + ++sequence + '@test.local',
      pwdHash: 'test-only',
    });
    const otherWallet = await dataSource
      .getRepository(Wallet)
      .save({ userId: other.id, balance: '123.00' });
    const result = await request(app.getHttpServer())
      .post(refundUrl())
      .send({
        ...walletInput,
        userId: other.id,
        walletId: otherWallet.id,
        amount: 999999,
        bankAccountId: 123,
        destinationBankBin: '970422',
        destinationBankAccountNumber: '123456',
        destinationBankAccountName: 'OTHER',
      })
      .expect(201);
    expect(result.body).toMatchObject({
      userId,
      amount: 50000,
      status: 'COMPLETED',
      refundMethod: 'WALLET',
    });
    expect(result.body).not.toHaveProperty('destinationBankAccountNumber');
    expect(
      await dataSource.getRepository(Wallet).findOneByOrFail({ userId }),
    ).toMatchObject({ balance: '60000.00' });
    expect(
      await dataSource
        .getRepository(Wallet)
        .findOneByOrFail({ userId: other.id }),
    ).toMatchObject({ balance: '123.00' });
    expect(
      await dataSource
        .getRepository(UserPackage)
        .findOneByOrFail({ id: userPackage.id }),
    ).toMatchObject({ refundedAt: expect.any(Date), autoRenew: false });
    expect(
      await dataSource.getRepository(Transaction).findBy({ userId }),
    ).toEqual([
      expect.objectContaining({
        type: 'REFUND',
        status: 'SUCCESS',
        method: 'wallet',
        amount: '50000.00',
      }),
    ]);
    const history = await request(app.getHttpServer())
      .get('/payment/refund-requests/mine')
      .expect(200);
    expect(history.body).toHaveLength(1);
    expect(history.body[0].id).toBe(result.body.id);
  });

  it('serializes simultaneous refunds: one succeeds, the other returns 422', async () => {
    const responses = await Promise.all([
      request(app.getHttpServer()).post(refundUrl()).send(walletInput),
      request(app.getHttpServer()).post(refundUrl()).send(walletInput),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 422,
    ]);
    expect(
      await dataSource.getRepository(Wallet).findOneByOrFail({ userId }),
    ).toMatchObject({ balance: '60000.00' });
    expect(
      await dataSource
        .getRepository(Transaction)
        .countBy({ userId, type: 'REFUND' as Transaction['type'] }),
    ).toBe(1);
    expect(await refunds.findByUserId(userId)).toHaveLength(1);
    expect(gateway.emitWalletUpdate).toHaveBeenCalledTimes(1);
  });

  it('rolls back money, transaction and package changes if saving history fails', async () => {
    jest
      .spyOn(refunds, 'saveWithManager')
      .mockRejectedValueOnce(new Error('injected storage failure'));
    await request(app.getHttpServer())
      .post(refundUrl())
      .send(walletInput)
      .expect(500);
    expect(
      await dataSource.getRepository(Wallet).findOneByOrFail({ userId }),
    ).toMatchObject({ balance: '10000.00' });
    expect(
      await dataSource
        .getRepository(UserPackage)
        .findOneByOrFail({ id: userPackage.id }),
    ).toMatchObject({ refundedAt: null, autoRenew: true });
    expect(
      await dataSource.getRepository(Transaction).countBy({ userId }),
    ).toBe(0);
    expect(await refunds.findByUserId(userId)).toHaveLength(0);
    expect(gateway.emitWalletUpdate).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .post(refundUrl())
      .send(walletInput)
      .expect(201);
  });

  it('does not refund packages belonging to another user', async () => {
    const originalUserId = userId;
    const other = await dataSource.getRepository(User).save({
      email: 'refund-' + runId + '-' + ++sequence + '@test.local',
      pwdHash: 'test-only',
    });
    await dataSource
      .getRepository(Wallet)
      .save({ userId: other.id, balance: '0.00' });
    userId = other.id;
    await request(app.getHttpServer())
      .post(refundUrl())
      .send(walletInput)
      .expect(404);
    expect(
      await dataSource
        .getRepository(Wallet)
        .findOneByOrFail({ userId: originalUserId }),
    ).toMatchObject({ balance: '10000.00' });
    expect(await refunds.findByUserId(originalUserId)).toHaveLength(0);
  });

  it('excludes refunded packages from renewal and from stacking the next purchase', async () => {
    await request(app.getHttpServer())
      .post(refundUrl())
      .send(walletInput)
      .expect(201);
    expect(await packages.setAutoRenewForActive(userId, true)).toBe(0);
    await service.purchasePackage(userId, servicePackage.id);
    const latest = await packages.findLatestByUserId(userId);
    expect(latest!.id).not.toBe(userPackage.id);
    expect(latest!.startsAt!.getTime()).toBeLessThan(Date.now() + 1000);
    // Even a legacy refunded row with autoRenew=true must never become a cron candidate.
    await dataSource.getRepository(UserPackage).update(userPackage.id, {
      autoRenew: true,
      expiresAt: new Date(Date.now() - 1000),
    });
    const candidates = await packages.findAutoRenewCandidates(
      new Date(Date.now() - 3600000),
      new Date(),
    );
    expect(
      candidates.some((candidate) => candidate.id === userPackage.id),
    ).toBe(false);
  });

  it('has no bank account or manual admin refund endpoints', async () => {
    await request(app.getHttpServer())
      .get('/payment/bank-accounts')
      .expect(404);
    await request(app.getHttpServer())
      .get('/payment/admin/refund-requests')
      .expect(404);
  });
});
