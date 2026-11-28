import { ReputationService } from '../src/modules/reputation/feature/reputation.service';
import {
  INestApplication,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
import { AdminPackageRepository } from '../src/modules/admin/data-access/admin-package.repository';
import { AdminPackagesController } from '../src/modules/admin/feature/admin-packages.controller';
import { AdminPackagesService } from '../src/modules/admin/feature/admin-packages.service';
import { AdminAuditService } from '../src/modules/admin/feature/admin-audit.service';
import { User } from '../src/modules/auth/data-access/user.entity';
import { Wallet } from '../src/modules/payment/data-access/wallet.entity';
import { Transaction } from '../src/modules/payment/data-access/transaction.entity';
import { ServicePackage } from '../src/modules/payment/data-access/service-package.entity';
import { UserPackage } from '../src/modules/payment/data-access/user-package.entity';
import { WalletRepository } from '../src/modules/payment/data-access/wallet.repository';
import { TransactionRepository } from '../src/modules/payment/data-access/transaction.repository';
import { ServicePackageRepository } from '../src/modules/payment/data-access/service-package.repository';
import { UserPackageRepository } from '../src/modules/payment/data-access/user-package.repository';
import { PackageRefundRequestRepository } from '../src/modules/payment/data-access/package-refund-request.repository';
import { PaymentService } from '../src/modules/payment/feature/payment.service';
import { QrCodeService } from '../src/modules/payment/feature/qr-code.service';
import { WalletGateway } from '../src/modules/payment/feature/wallet.gateway';
import { NotificationService } from '../src/modules/notification/feature/notification.service';
import { SystemParametersService } from '../src/modules/system/feature/parameters/system-parameters.service';
import { VehicleCheckinService } from '../src/modules/vehicle-checkin/feature/vehicle-checkin.service';
import { Vehicle } from '../src/modules/vehicle-checkin/data-access/vehicle.entity';
import { ParkingSession } from '../src/modules/vehicle-checkin/data-access/parking-session.entity';
import { CheckinStatus } from '../src/modules/vehicle-checkin/util/vehicle-checkin.constants';
import { parseRuntimePolicy } from '../src/modules/system/util/runtime-parameter.policy';
import { PAYMENT_POLICY } from '../src/modules/payment/util/payment-parameters.policy';
import { RestrictServicePackageDeletion1770000000033 } from '../src/database/migrations/1770000000033-RestrictServicePackageDeletion';
import {
  PARKING_SESSION_SERVICE_PACKAGE_FK,
  USER_PACKAGE_SERVICE_PACKAGE_FK,
} from '../src/modules/payment/util/service-package-reference.util';

// No fallback to .env, no AppModule, cron, hardware or application database.
const databaseUrl = process.env.PACKAGE_DELETION_TEST_DATABASE_URL;
const describePostgres = databaseUrl ? describe : describe.skip;
const sqlDirectory = process.env.PACKAGE_DELETION_SQL_DIR;
const describeManualSql = sqlDirectory ? describe : describe.skip;
const manualSqlFiles = [
  '01-check.sql',
  '02-apply.sql',
  '03-test-data.sql',
  '04-cleanup.sql',
] as const;
type ManualSqlFile = (typeof manualSqlFiles)[number];
const sqlContents = new Map<ManualSqlFile, string>();
const sql = (name: ManualSqlFile): string => {
  const content = sqlContents.get(name);
  if (content === undefined) throw new Error(`Manual SQL not loaded: ${name}`);
  return content;
};
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

describePostgres('Package deletion (isolated PostgreSQL + HTTP)', () => {
  let db: DataSource;
  let app: INestApplication;
  let admin: AdminPackagesService;
  let payment: PaymentService;
  let catalog: ServicePackageRepository;
  let purchases: UserPackageRepository;
  let repository: AdminPackageRepository;
  let userId: number;
  let pkg: ServicePackage;
  let vehicleId: number | undefined;
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const gateway = { emitWalletUpdate: jest.fn() };
  const actor = { userId: 1 } as Parameters<AdminPackagesService['remove']>[1];
  const runId = Date.now();
  let sequence = 0;

  beforeAll(async () => {
    const url = new URL(databaseUrl!);
    if (
      !['localhost', '127.0.0.1'].includes(url.hostname) ||
      url.pathname !== '/unipark_package_deletion_test'
    ) {
      throw new Error(
        'Use a disposable local database named unipark_package_deletion_test',
      );
    }
    db = new DataSource({
      type: 'postgres',
      url: databaseUrl,
      entities: [join(__dirname, '../src/**/*.entity.ts')],
      synchronize: true,
      extra: { application_name: 'unipark-package-deletion-test', max: 5 },
    });
    await db.initialize();
    repository = new AdminPackageRepository(
      db.getRepository(ServicePackage),
      db,
    );
    catalog = new ServicePackageRepository(db.getRepository(ServicePackage));
    purchases = new UserPackageRepository(db.getRepository(UserPackage));
    const parameters = {
      readPolicy: jest.fn(async () =>
        parseRuntimePolicy(PAYMENT_POLICY, new Map()),
      ),
    } as unknown as SystemParametersService;
    admin = new AdminPackagesService(
      repository,
      audit as unknown as AdminAuditService,
      parameters,
    );
    payment = new PaymentService(
      db,
      new WalletRepository(db.getRepository(Wallet)),
      new TransactionRepository(db.getRepository(Transaction)),
      catalog,
      purchases,
      {} as PackageRefundRequestRepository,
      {} as QrCodeService,
      gateway as unknown as WalletGateway,
      new ConfigService(),
      parameters,
      {} as VehicleCheckinService,
      {} as NotificationService,
      {
        getBenefits: async () => ({ packageDiscountPercent: 0 }),
      } as unknown as ReputationService,
    );
    const module = await Test.createTestingModule({
      controllers: [AdminPackagesController],
      providers: [{ provide: AdminPackagesService, useValue: admin }],
    }).compile();
    app = module.createNestApplication();
    // This harness supplies the result of authentication; app authorization has separate tests.
    app.use((req: { user: unknown }, _res: unknown, next: () => void) => {
      req.user = actor;
      next();
    });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalInterceptors(new TransformInterceptor());
    await app.init();
  }, 60000);

  beforeEach(async () => {
    audit.log.mockClear();
    gateway.emitWalletUpdate.mockClear();
    vehicleId = undefined;
    const user = await db.getRepository(User).save({
      email: `pkg-delete-${runId}-${++sequence}@test.local`,
      pwdHash: 'test-only',
    });
    userId = user.id;
    await db.getRepository(Wallet).save({ userId, balance: '100000.00' });
    pkg = await db.getRepository(ServicePackage).save({
      name: `Package deletion ${runId}-${sequence}`,
      price: '50000.00',
      durationDays: 30,
    });
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    if (!db?.isInitialized) return;
    await db.query('DELETE FROM parking_sessions WHERE package_id = $1', [
      pkg.id,
    ]);
    await db.getRepository(User).delete(userId);
    if (vehicleId) await db.getRepository(Vehicle).delete(vehicleId);
    await db.getRepository(ServicePackage).delete(pkg.id);
  });

  afterAll(async () => {
    if (app) await app.close();
    if (db?.isInitialized) await db.destroy();
  });

  const buyRecord = (overrides: Partial<UserPackage> = {}) =>
    db.getRepository(UserPackage).save({
      userId,
      packageId: pkg.id,
      startsAt: new Date(),
      expiresAt: new Date(Date.now() + 30 * 86400000),
      autoRenew: false,
      ...overrides,
    });
  const walletBalance = async () =>
    (await db.getRepository(Wallet).findOneByOrFail({ userId })).balance;

  it.each([true, false])(
    'deletes an unused package (active=%s) and returns 404 on retry',
    async (isActive) => {
      await db.getRepository(ServicePackage).update(pkg.id, { isActive });
      const response = await request(app.getHttpServer())
        .delete(`/admin/packages/${pkg.id}`)
        .expect(200);
      expect(response.body.data).toEqual({ status: 'deleted' });
      await request(app.getHttpServer())
        .delete(`/admin/packages/${pkg.id}`)
        .expect(404);
      expect(audit.log).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['unused', 'expired', 'cancelled', 'refunded', 'queued', 'hidden'])(
    'preserves %s purchase history and rejects deletion with 409',
    async (state) => {
      const record = await buyRecord({
        ...(state === 'expired'
          ? { expiresAt: new Date(Date.now() - 86400000) }
          : {}),
        ...(state === 'cancelled' ? { cancelledAt: new Date() } : {}),
        ...(state === 'refunded' ? { refundedAt: new Date() } : {}),
        ...(state === 'queued'
          ? { startsAt: new Date(Date.now() + 86400000) }
          : {}),
      });
      if (state === 'hidden')
        await db
          .getRepository(ServicePackage)
          .update(pkg.id, { isActive: false });
      const before = await db
        .getRepository(UserPackage)
        .findOneByOrFail({ id: record.id });
      await request(app.getHttpServer())
        .delete(`/admin/packages/${pkg.id}`)
        .expect(409);
      expect(
        await db.getRepository(UserPackage).findOneByOrFail({ id: record.id }),
      ).toEqual(before);
      const list = await request(app.getHttpServer())
        .get('/admin/packages')
        .expect(200);
      expect(
        list.body.data.find((item: { id: number }) => item.id === pkg.id),
      ).toMatchObject({ purchaseCount: 1, usageCount: 0, canDelete: false });
      expect(await walletBalance()).toBe('100000.00');
      expect(audit.log).not.toHaveBeenCalled();
    },
  );

  it('enforces the purchase FK even for direct SQL deletion', async () => {
    const record = await buyRecord();
    await expect(
      db.query('DELETE FROM service_packages WHERE id = $1', [pkg.id]),
    ).rejects.toMatchObject({
      driverError: { constraint: USER_PACKAGE_SERVICE_PACKAGE_FK },
    });
    expect(
      await db.getRepository(UserPackage).findOneBy({ id: record.id }),
    ).not.toBeNull();
  });

  it('preserves legacy session references, independently of purchase history', async () => {
    const vehicle = await db
      .getRepository(Vehicle)
      .save({ plate: `TEST-${runId}-${sequence}`, userId });
    vehicleId = vehicle.id;
    const session = await db.getRepository(ParkingSession).save({
      vehicleId,
      packageId: String(pkg.id),
      entryPlate: vehicle.plate,
      status: CheckinStatus.CHECKED_OUT,
    });
    await request(app.getHttpServer())
      .delete(`/admin/packages/${pkg.id}`)
      .expect(409);
    await expect(
      db.query('DELETE FROM service_packages WHERE id = $1', [pkg.id]),
    ).rejects.toMatchObject({
      driverError: { constraint: PARKING_SESSION_SERVICE_PACKAGE_FK },
    });
    expect(
      await db
        .getRepository(ParkingSession)
        .findOneByOrFail({ id: session.id }),
    ).toMatchObject({ packageId: pkg.id });
    expect(
      (await admin.list()).find((item) => item.id === pkg.id),
    ).toMatchObject({ purchaseCount: 0, usageCount: 1, canDelete: false });
  });

  it('hiding preserves paid entitlements and stops new purchases and auto-renew', async () => {
    const record = await buyRecord();
    const expiry = record.expiresAt;
    const response = await request(app.getHttpServer())
      .patch(`/admin/packages/${pkg.id}/visibility`)
      .send({ isActive: false })
      .expect(200);
    expect(response.body.data).toMatchObject({
      isActive: false,
      purchaseCount: 1,
      canDelete: false,
    });
    expect(await payment.hasActivePackage(userId)).toBe(true);
    expect(
      (await db.getRepository(UserPackage).findOneByOrFail({ id: record.id }))
        .expiresAt,
    ).toEqual(expiry);
    await expect(
      payment.purchasePackage(userId, pkg.id),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(payment.autoRenewPackage(userId, pkg.id)).resolves.toEqual({
      status: 'PACKAGE_UNAVAILABLE',
    });
    expect(await walletBalance()).toBe('100000.00');
  });

  it('waits for a concurrent purchase to commit, then refuses deletion', async () => {
    const inserted = deferred();
    const release = deferred();
    const insert = purchases.createWithManager.bind(purchases);
    jest
      .spyOn(purchases, 'createWithManager')
      .mockImplementation(async (manager, value) => {
        const record = await insert(manager, value);
        inserted.resolve();
        await release.promise;
        return record;
      });
    const buying = payment.purchasePackage(userId, pkg.id);
    await inserted.promise;
    const deleting = repository.remove(pkg.id);
    try {
      const deadline = Date.now() + 5000;
      let blocked = false;
      while (!blocked && Date.now() < deadline) {
        const [row] =
          await db.query(`SELECT EXISTS(SELECT 1 FROM pg_stat_activity
          WHERE application_name = 'unipark-package-deletion-test'
            AND wait_event_type = 'Lock' AND query ILIKE '%service_packages%') AS blocked`);
        blocked = row.blocked;
        if (!blocked) await new Promise((done) => setTimeout(done, 10));
      }
      expect(blocked).toBe(true);
    } finally {
      release.resolve();
    }
    await buying;
    expect(await deleting).toEqual({ status: 'in_use' });
    expect(await walletBalance()).toBe('50000.00');
    expect(
      await db.getRepository(UserPackage).countBy({ packageId: pkg.id }),
    ).toBe(1);
    expect(await db.getRepository(Transaction).countBy({ userId })).toBe(1);
  });

  it('rolls back the wallet and transaction if deletion wins after the catalog lookup', async () => {
    const loaded = deferred();
    const release = deferred();
    const lookup = catalog.findActiveById.bind(catalog);
    jest.spyOn(catalog, 'findActiveById').mockImplementation(async (id) => {
      const result = await lookup(id);
      loaded.resolve();
      await release.promise;
      return result;
    });
    const outcome = payment.purchasePackage(userId, pkg.id).then(
      () => null,
      (error: unknown) => error,
    );
    await loaded.promise;
    try {
      expect(await repository.remove(pkg.id)).toMatchObject({
        status: 'deleted',
      });
    } finally {
      release.resolve();
    }
    expect(await outcome).toBeInstanceOf(NotFoundException);
    expect(await walletBalance()).toBe('100000.00');
    expect(await db.getRepository(Transaction).countBy({ userId })).toBe(0);
    expect(await db.getRepository(UserPackage).countBy({ userId })).toBe(0);
    expect(gateway.emitWalletUpdate).not.toHaveBeenCalled();
  });

  it('rolls back stale auto-renew if the package was deleted', async () => {
    await repository.remove(pkg.id);
    jest.spyOn(catalog, 'findActiveById').mockResolvedValue(pkg);
    await expect(payment.autoRenewPackage(userId, pkg.id)).resolves.toEqual({
      status: 'PACKAGE_UNAVAILABLE',
    });
    expect(await walletBalance()).toBe('100000.00');
    expect(await db.getRepository(Transaction).countBy({ userId })).toBe(0);
    expect(gateway.emitWalletUpdate).not.toHaveBeenCalled();
  });

  it('applies the migration repeatedly without changing purchase history', async () => {
    const record = await buyRecord();
    const runner = db.createQueryRunner();
    await runner.connect();
    try {
      const migration = new RestrictServicePackageDeletion1770000000033();
      await runner.startTransaction();
      await migration.down(runner);
      await migration.up(runner);
      await migration.up(runner);
      await runner.commitTransaction();
      const constraints = await runner.query(
        `SELECT conname, confdeltype FROM pg_constraint
        WHERE conname IN ($1, $2) ORDER BY conname`,
        [USER_PACKAGE_SERVICE_PACKAGE_FK, PARKING_SESSION_SERVICE_PACKAGE_FK],
      );
      expect(constraints).toHaveLength(2);
      expect(
        constraints.every(
          (row: { confdeltype: string }) => row.confdeltype === 'r',
        ),
      ).toBe(true);
      expect(
        await db.getRepository(UserPackage).findOneBy({ id: record.id }),
      ).not.toBeNull();
      const changes = await db.driver.createSchemaBuilder().log();
      // Ignore unrelated existing wallet default drift; package relations must match metadata.
      expect(
        changes.upQueries.filter((query) =>
          /user_packages|parking_sessions|service_packages/.test(query.query),
        ),
      ).toEqual([]);
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
    }
  });

  describeManualSql('Manual SQL (opt in with PACKAGE_DELETION_SQL_DIR)', () => {
    beforeAll(() => {
      const directory = resolve(sqlDirectory!);
      for (const name of manualSqlFiles) {
        const file = join(directory, name);
        try {
          sqlContents.set(name, readFileSync(file, 'utf8'));
        } catch {
          throw new Error(
            `PACKAGE_DELETION_SQL_DIR requires a readable file: ${file}`,
          );
        }
      }
    });

    it('applies external manual DDL repeatedly without changing purchase history', async () => {
      const record = await buyRecord();
      const before = await db
        .getRepository(UserPackage)
        .findOneByOrFail({ id: record.id });
      const runner = db.createQueryRunner();
      await runner.connect();
      try {
        await runner.startTransaction();
        await new RestrictServicePackageDeletion1770000000033().down(runner);
        await runner.commitTransaction();
        await runner.query(sql('01-check.sql'));
        await runner.query(sql('02-apply.sql'));
        await runner.query(sql('02-apply.sql'));
        const constraints = await runner.query(
          `SELECT conname, confdeltype FROM pg_constraint WHERE conname IN ($1, $2)`,
          [USER_PACKAGE_SERVICE_PACKAGE_FK, PARKING_SESSION_SERVICE_PACKAGE_FK],
        );
        expect(constraints).toHaveLength(2);
        expect(
          constraints.every(
            (row: { confdeltype: string }) => row.confdeltype === 'r',
          ),
        ).toBe(true);
        expect(
          await db
            .getRepository(UserPackage)
            .findOneByOrFail({ id: record.id }),
        ).toEqual(before);
      } catch (error) {
        // A failing external script can leave a transaction open on this connection.
        await runner.query('ROLLBACK');
        throw error;
      } finally {
        await runner.release();
      }
    });

    it('validates external manual fixtures and scoped cleanup without changing wallets', async () => {
      await db.query(
        sql('03-test-data.sql').replace(
          'test_user_id integer := 0;',
          `test_user_id integer := ${userId};`,
        ),
      );
      try {
        const fixtures = (await admin.list()).filter(
          (item) => item.description === 'package-deletion-fixture-v1',
        );
        expect(fixtures).toHaveLength(9);
        for (const item of fixtures) {
          const unsold = item.name.includes('unsold-');
          expect(item.canDelete).toBe(unsold);
          expect(await repository.remove(item.id)).toMatchObject({
            status: unsold ? 'deleted' : 'in_use',
          });
        }
      } finally {
        await db.query(sql('04-cleanup.sql'));
      }
      await db.query(sql('04-cleanup.sql'));
      expect(
        await db
          .getRepository(ServicePackage)
          .countBy({ description: 'package-deletion-fixture-v1' }),
      ).toBe(0);
      expect(await walletBalance()).toBe('100000.00');
      expect(await db.getRepository(Transaction).countBy({ userId })).toBe(0);
    });
  });
});
