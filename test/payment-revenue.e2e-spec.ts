import { ReputationService } from '../src/modules/reputation/feature/reputation.service';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { join } from 'node:path';
import { DataSource, EntityManager } from 'typeorm';
import request from 'supertest';
import { PaymentService } from '../src/modules/payment/feature/payment.service';
import { PaymentController } from '../src/modules/payment/feature/payment.controller';
import { VehicleCheckinService } from '../src/modules/vehicle-checkin/feature/vehicle-checkin.service';
import { VehicleCheckinRepository } from '../src/modules/vehicle-checkin/data-access/vehicle-checkin.repository';
import { Vehicle } from '../src/modules/vehicle-checkin/data-access/vehicle.entity';
import { ParkingSession } from '../src/modules/vehicle-checkin/data-access/parking-session.entity';
import { RfidCard } from '../src/modules/vehicle-checkin/data-access/rfid-card.entity';
import { CameraConfig } from '../src/modules/vehicle-checkin/data-access/camera-config.entity';
import { Gate } from '../src/modules/vehicle-checkin/data-access/gate.entity';
import { Wallet } from '../src/modules/payment/data-access/wallet.entity';
import { User } from '../src/modules/auth/data-access/user.entity';
import { Transaction } from '../src/modules/payment/data-access/transaction.entity';
import { ServicePackage } from '../src/modules/payment/data-access/service-package.entity';
import { UserPackage } from '../src/modules/payment/data-access/user-package.entity';
import { PackageRefundRequest } from '../src/modules/payment/data-access/package-refund-request.entity';
import { WalletRepository } from '../src/modules/payment/data-access/wallet.repository';
import { TransactionRepository } from '../src/modules/payment/data-access/transaction.repository';
import { ServicePackageRepository } from '../src/modules/payment/data-access/service-package.repository';
import { UserPackageRepository } from '../src/modules/payment/data-access/user-package.repository';
import { PackageRefundRequestRepository } from '../src/modules/payment/data-access/package-refund-request.repository';
import { SystemParametersService } from '../src/modules/system/feature/parameters/system-parameters.service';
import { parseRuntimePolicy } from '../src/modules/system/util/runtime-parameter.policy';
import { QrCodeService } from '../src/modules/payment/feature/qr-code.service';
import { WalletGateway } from '../src/modules/payment/feature/wallet.gateway';
import { NotificationService } from '../src/modules/notification/feature/notification.service';
import { SepayWebhookPayloadDto } from '../src/modules/payment/dto/sepay-webhook-payload.dto';
import {
  TransactionStatus,
  TransactionType,
  PaymentMethod,
} from '../src/modules/payment/util/payment.constants';
import {
  CheckinStatus,
  CheckoutPaymentMethod,
} from '../src/modules/vehicle-checkin/util/vehicle-checkin.constants';
import { AdminFinanceRepository } from '../src/modules/admin/data-access/admin-finance.repository';
import { AdminReportRepository } from '../src/modules/admin/data-access/admin-report.repository';
import { AdminReportsService } from '../src/modules/admin/feature/admin-reports.service';
import { ReportGranularity } from '../src/modules/admin/util/admin.constants';
import { DashboardRepository } from '../src/modules/dashboard/data-access/dashboard.repository';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
import { AllowGuestParkingTransactions1770000000034 } from '../src/database/migrations/1770000000034-AllowGuestParkingTransactions';
import { generateReferenceCode } from '../src/modules/payment/util/reference-code.util';

// Opt in only with a disposable local DB. Never read the application's .env or AppModule.
const databaseUrl = process.env.PAYMENT_REVENUE_TEST_DATABASE_URL;
const describePostgres = databaseUrl ? describe : describe.skip;

describePostgres(
  'Guest payment, revenue and one refund policy (PostgreSQL + HTTP)',
  () => {
    let db: DataSource;
    let app: INestApplication;
    let payment: PaymentService;
    let checkin: VehicleCheckinService;
    let finance: AdminFinanceRepository;
    let dashboard: DashboardRepository;
    let reports: AdminReportsService;
    let userId: number;
    let vehicle: Vehicle;
    let session: ParkingSession;
    let pkg: ServicePackage;
    let reference: string;
    let payload: SepayWebhookPayloadDto;
    let extraTransactions: number[];
    let providerIds: string[];
    let sequence = 0;
    const runId = Date.now();
    const mqtt = { publish: jest.fn() };
    const gateway = { broadcastCheckoutPaymentConfirmed: jest.fn() };
    const slots = { publish: jest.fn().mockResolvedValue(undefined) };
    const walletGateway = { emitWalletUpdate: jest.fn() };

    beforeAll(async () => {
      const url = new URL(databaseUrl!);
      if (
        !['localhost', '127.0.0.1'].includes(url.hostname) ||
        url.pathname !== '/unipark_payment_revenue_test'
      ) {
        throw new Error(
          'Use a disposable local database named unipark_payment_revenue_test',
        );
      }
      db = new DataSource({
        type: 'postgres',
        url: databaseUrl,
        entities: [join(__dirname, '../src/**/*.entity.ts')],
        synchronize: true,
        extra: { max: 6 },
      });
      await db.initialize();
      const repository = new VehicleCheckinRepository(
        db.getRepository(Vehicle),
        db.getRepository(ParkingSession),
        db.getRepository(RfidCard),
        db.getRepository(CameraConfig),
        db.getRepository(Gate),
      );
      checkin = new VehicleCheckinService(
        mqtt as never,
        {} as never,
        {} as never,
        repository,
        {} as never,
        new ConfigService(),
        {} as never,
        gateway as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        slots as never,
        {
          assertOverrideAllowed: async () => undefined,
          recordOverride: async () => ({ id: '1', chainSeq: '1' }),
          recordEmergencyScan: async () => null,
          notifyOwnerOfManualExit: () => undefined,
        } as never,
        {
          findActiveHold: async () => null,
          recordBlockedExit: async () => undefined,
        } as never,
      );
      const parameters = {
        readPolicy: jest.fn(async (policy) =>
          parseRuntimePolicy(policy, new Map()),
        ),
        getNumber: jest.fn().mockResolvedValue(48),
        getBoolean: jest.fn().mockResolvedValue(false),
      } as unknown as SystemParametersService;
      payment = new PaymentService(
        db,
        new WalletRepository(db.getRepository(Wallet)),
        new TransactionRepository(db.getRepository(Transaction)),
        new ServicePackageRepository(db.getRepository(ServicePackage)),
        new UserPackageRepository(db.getRepository(UserPackage)),
        new PackageRefundRequestRepository(
          db.getRepository(PackageRefundRequest),
        ),
        {} as QrCodeService,
        walletGateway as unknown as WalletGateway,
        new ConfigService(),
        parameters,
        checkin,
        {} as NotificationService,
        {
        getBenefits: async () => ({ packageDiscountPercent: 0 }),
      } as unknown as ReputationService,
      );
      finance = new AdminFinanceRepository(db);
      dashboard = new DashboardRepository(db);
      reports = new AdminReportsService(
        new AdminReportRepository(db),
        parameters,
      );
      const module = await Test.createTestingModule({
        controllers: [PaymentController],
        providers: [{ provide: PaymentService, useValue: payment }],
      }).compile();
      app = module.createNestApplication();
      app.use((req: { user: unknown }, _res: unknown, next: () => void) => {
        req.user = { userId, role: 'student' };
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
      jest.clearAllMocks();
      sequence++;
      reference = generateReferenceCode();
      extraTransactions = [];
      payload = Object.assign(new SepayWebhookPayloadDto(), {
        id: runId + sequence,
        gateway: 'TestBank',
        transactionDate: '2026-11-07 12:00:00',
        accountNumber: 'test',
        transferType: 'in',
        transferAmount: 15000,
        content: `PAY ${reference}`,
      });
      providerIds = [String(payload.id)];
      const user = await db
        .getRepository(User)
        .save({
          email: `revenue-${runId}-${sequence}@test.local`,
          pwdHash: 'test-only',
        });
      userId = user.id;
      await db.getRepository(Wallet).save({ userId, balance: '100000.00' });
      vehicle = await db
        .getRepository(Vehicle)
        .save({ plate: `TEST-REV-${runId}-${sequence}` });
      session = await db
        .getRepository(ParkingSession)
        .save({
          vehicleId: vehicle.id,
          userId: null,
          entryPlate: vehicle.plate,
          exitPlate: vehicle.plate,
          status: CheckinStatus.AWAITING_PAYMENT,
          feeCharged: '15000.00',
          paymentReferenceCode: reference,
          checkoutPaymentMethod: CheckoutPaymentMethod.SEPAY_PENDING,
        });
      pkg = await db
        .getRepository(ServicePackage)
        .save({
          name: `Revenue ${runId}-${sequence}`,
          price: '50000.00',
          durationDays: 30,
        });
    });

    afterEach(async () => {
      jest.restoreAllMocks();
      if (!db?.isInitialized) return;
      await db.getRepository(Vehicle).delete(vehicle.id);
      await db.getRepository(User).delete(userId);
      await db.getRepository(ServicePackage).delete(pkg.id);
      await db.query(
        'DELETE FROM transactions WHERE sepay_transaction_id = ANY($1::bigint[]) OR id = ANY($2::int[])',
        [providerIds, extraTransactions],
      );
    });
    afterAll(async () => {
      if (app) await app.close();
      if (db?.isInitialized) await db.destroy();
    });

    const balance = async () =>
      (await db.getRepository(Wallet).findOneByOrFail({ userId })).balance;
    const guestTransactions = () =>
      db
        .getRepository(Transaction)
        .findBy({ sepayTransactionId: String(payload.id) });

    it('records direct guest revenue, links the session and opens the barrier exactly once', async () => {
      await payment.handleSepayWebhook(payload);
      const [tx] = await guestTransactions();
      expect(tx).toMatchObject({
        walletId: null,
        userId: null,
        type: TransactionType.PARKING_FEE,
        status: TransactionStatus.SUCCESS,
        method: PaymentMethod.BANK_TRANSFER,
        amount: '15000.00',
        referenceCode: reference,
        sepayTransactionId: String(payload.id),
      });
      expect(tx.sepayRawPayload).toMatchObject({ id: payload.id });
      expect(
        await db
          .getRepository(ParkingSession)
          .findOneByOrFail({ id: session.id }),
      ).toMatchObject({
        status: CheckinStatus.CHECKED_OUT,
        paymentTransactionId: tx.id,
      });
      expect(await balance()).toBe('100000.00');
      expect(mqtt.publish).toHaveBeenCalledTimes(1);
      expect(gateway.broadcastCheckoutPaymentConfirmed).toHaveBeenCalledTimes(
        1,
      );
      expect(slots.publish).toHaveBeenCalledTimes(1);
      const detail = await finance.findTransaction(tx.id);
      expect(detail).toMatchObject({
        walletId: null,
        walletBalance: null,
        userId: null,
      });
      const [list] = await finance.findTransactions({ page: 1, limit: 100 });
      expect(list.some((row) => row.id === tx.id)).toBe(true);
      expect(
        (await finance.transactionSummary({ page: 1, limit: 100 }))
          .successAmountByType.PARKING_FEE,
      ).toBe(15000);
    });

    it.each(['amount', 'reference', 'closed', 'member'])(
      'does not record or open a gate for invalid %s',
      async (kind) => {
        if (kind === 'amount') payload.transferAmount = 14000;
        if (kind === 'reference') payload.content = 'PAY UPZZZZZZZZ';
        if (kind === 'closed')
          await db
            .getRepository(ParkingSession)
            .update(session.id, { status: CheckinStatus.CHECKED_OUT });
        if (kind === 'member')
          await db.getRepository(ParkingSession).update(session.id, { userId });
        await payment.handleSepayWebhook(payload);
        expect(await guestTransactions()).toHaveLength(0);
        expect(mqtt.publish).not.toHaveBeenCalled();
        expect(
          gateway.broadcastCheckoutPaymentConfirmed,
        ).not.toHaveBeenCalled();
      },
    );

    it('handles repeated and concurrent webhooks, including a second provider ID for the same QR', async () => {
      await Promise.all([
        payment.handleSepayWebhook(payload),
        payment.handleSepayWebhook(payload),
      ]);
      await payment.handleSepayWebhook(payload);
      const second = { ...payload, id: payload.id + 100000 };
      providerIds.push(String(second.id));
      await payment.handleSepayWebhook(second);
      expect(
        await db
          .getRepository(Transaction)
          .countBy({ referenceCode: reference }),
      ).toBe(1);
      expect(mqtt.publish).toHaveBeenCalledTimes(1);
      expect(gateway.broadcastCheckoutPaymentConfirmed).toHaveBeenCalledTimes(
        1,
      );
    });

    it('does not use one provider transaction to pay two sessions concurrently', async () => {
      const otherRef = generateReferenceCode();
      await db
        .getRepository(ParkingSession)
        .save({
          vehicleId: vehicle.id,
          entryPlate: vehicle.plate,
          status: CheckinStatus.AWAITING_PAYMENT,
          feeCharged: '15000.00',
          paymentReferenceCode: otherRef,
        });
      await Promise.all([
        payment.handleSepayWebhook(payload),
        payment.handleSepayWebhook({ ...payload, content: `PAY ${otherRef}` }),
      ]);
      expect(await guestTransactions()).toHaveLength(1);
      const sessions = await db
        .getRepository(ParkingSession)
        .findBy({ vehicleId: vehicle.id });
      expect(
        sessions.filter((row) => row.status === CheckinStatus.CHECKED_OUT),
      ).toHaveLength(1);
      expect(mqtt.publish).toHaveBeenCalledTimes(1);
    });

    it.each(['transaction', 'session'])(
      'rolls back both writes on a %s save failure, with no gate/realtime effects',
      async (stage) => {
        const original = EntityManager.prototype.save;
        const save = jest.spyOn(EntityManager.prototype, 'save');
        if (stage === 'session') save.mockImplementationOnce(original);
        save.mockRejectedValueOnce(new Error('injected save failure'));
        await expect(payment.handleSepayWebhook(payload)).rejects.toThrow(
          'injected save failure',
        );
        expect(await guestTransactions()).toHaveLength(0);
        expect(
          await db
            .getRepository(ParkingSession)
            .findOneByOrFail({ id: session.id }),
        ).toMatchObject({
          status: CheckinStatus.AWAITING_PAYMENT,
          paymentTransactionId: null,
        });
        expect(mqtt.publish).not.toHaveBeenCalled();
        expect(
          gateway.broadcastCheckoutPaymentConfirmed,
        ).not.toHaveBeenCalled();
        expect(slots.publish).not.toHaveBeenCalled();
      },
    );

    it('keeps a committed payment successful when realtime publication fails', async () => {
      gateway.broadcastCheckoutPaymentConfirmed.mockImplementationOnce(() => {
        throw new Error('socket down');
      });
      await expect(
        payment.handleSepayWebhook(payload),
      ).resolves.toBeUndefined();
      await payment.handleSepayWebhook(payload);
      expect(await guestTransactions()).toHaveLength(1);
      expect(mqtt.publish).toHaveBeenCalledTimes(1);
    });

    it('reports gross/refund/net consistently, excludes topups and failed/pending rows, and respects Vietnam date boundaries', async () => {
      const wallet = await db.getRepository(Wallet).findOneByOrFail({ userId });
      const rows: [
        TransactionType,
        TransactionStatus,
        string,
        string,
        boolean?,
      ][] = [
        [
          TransactionType.PARKING_FEE,
          TransactionStatus.SUCCESS,
          '15000',
          '2026-11-06T17:00:00Z',
          true,
        ],
        [
          TransactionType.PACKAGE_PURCHASE,
          TransactionStatus.SUCCESS,
          '100000',
          '2026-11-07T00:00:00Z',
        ],
        [
          TransactionType.REFUND,
          TransactionStatus.SUCCESS,
          '100000',
          '2026-11-07T01:00:00Z',
        ],
        [
          TransactionType.TOPUP,
          TransactionStatus.SUCCESS,
          '900000',
          '2026-11-07T02:00:00Z',
        ],
        [
          TransactionType.PARKING_FEE,
          TransactionStatus.PENDING,
          '999999',
          '2026-11-07T03:00:00Z',
        ],
        [
          TransactionType.REFUND,
          TransactionStatus.FAILED,
          '999999',
          '2026-11-07T04:00:00Z',
        ],
        [
          TransactionType.PARKING_FEE,
          TransactionStatus.SUCCESS,
          '7000',
          '2026-11-06T16:59:59Z',
        ],
        [
          TransactionType.REFUND,
          TransactionStatus.SUCCESS,
          '20000',
          '2026-11-07T17:00:00Z',
        ],
      ];
      for (const [type, status, amount, at, guest] of rows) {
        const tx = await db
          .getRepository(Transaction)
          .save({
            walletId: guest ? null : wallet.id,
            userId: guest ? null : userId,
            type,
            status,
            amount,
            createdAt: new Date(at),
            method: guest ? PaymentMethod.BANK_TRANSFER : PaymentMethod.WALLET,
          });
        // Application reporting treats timestamp columns as UTC. Seed that exact
        // storage convention, independently of the Windows/pg driver's timezone.
        await db.query(
          "UPDATE transactions SET created_at = $1::timestamptz AT TIME ZONE 'UTC' WHERE id = $2",
          [at, tx.id],
        );
        extraTransactions.push(tx.id);
      }
      const range = { from: '2026-11-07', to: '2026-11-07' };
      const kpis = await dashboard.adminKpis('Asia/Ho_Chi_Minh', range);
      expect(kpis).toMatchObject({
        revenue: 115000,
        refund: 100000,
        revenuePrev: 7000,
        refundPrev: 0,
      });
      expect(await dashboard.revenueByDay('Asia/Ho_Chi_Minh', range)).toEqual([
        {
          date: range.from,
          parkingFee: 15000,
          packagePurchase: 100000,
          refund: 100000,
          netRevenue: 15000,
        },
      ]);
      for (const granularity of [
        ReportGranularity.DAY,
        ReportGranularity.WEEK,
        ReportGranularity.MONTH,
      ]) {
        const report = await reports.build({ ...range, granularity });
        expect(report.totals).toMatchObject({
          revenue: 115000,
          refund: 100000,
          netRevenue: 15000,
          topup: 900000,
        });
      }
      const refundOnly = await reports.build({
        from: '2026-11-08',
        to: '2026-11-08',
        granularity: ReportGranularity.DAY,
      });
      expect(refundOnly.totals).toMatchObject({
        revenue: 0,
        refund: 20000,
        netRevenue: -20000,
      });
    });

    it('preserves the current app refund API and prevents a second refund', async () => {
      await payment.purchasePackage(userId, pkg.id, 'student');
      const purchase = await db
        .getRepository(UserPackage)
        .findOneByOrFail({ userId });
      const eligible = await request(app.getHttpServer())
        .get(`/payment/packages/${purchase.id}/refund-eligibility`)
        .expect(200);
      expect(eligible.body.data).toMatchObject({
        eligible: true,
        amount: 50000,
      });
      await request(app.getHttpServer())
        .post(`/payment/packages/${purchase.id}/refund-request`)
        .send({ refundMethod: 'WALLET' })
        .expect(201);
      expect(await balance()).toBe('100000.00');
      await request(app.getHttpServer())
        .post(`/payment/packages/${purchase.id}/refund-request`)
        .send({ refundMethod: 'WALLET' })
        .expect(422);
      expect(
        await db
          .getRepository(Transaction)
          .countBy({ userId, type: TransactionType.REFUND }),
      ).toBe(1);
    });

    it.each(['expired', 'used', 'foreign'])(
      'rejects an app refund that is %s without changing money',
      async (kind) => {
        await payment.purchasePackage(userId, pkg.id, 'student');
        const purchase = await db
          .getRepository(UserPackage)
          .findOneByOrFail({ userId });
        if (kind === 'expired')
          await db
            .getRepository(UserPackage)
            .update(purchase.id, {
              purchasedAt: new Date(Date.now() - 49 * 3600000),
            });
        if (kind === 'foreign')
          await db
            .getRepository(UserPackage)
            .update(purchase.id, {
              userId: (
                await db
                  .getRepository(User)
                  .save({
                    email: `other-${runId}-${sequence}@test.local`,
                    pwdHash: 'test',
                  })
              ).id,
            });
        if (kind === 'used') {
          await db
            .getRepository(UserPackage)
            .update(purchase.id, { startsAt: new Date(Date.now() - 3600000) });
          await db
            .getRepository(ParkingSession)
            .save({
              vehicleId: vehicle.id,
              userId,
              entryPlate: vehicle.plate,
              exitTime: new Date(),
              status: CheckinStatus.CHECKED_OUT,
              checkoutPaymentMethod: CheckoutPaymentMethod.ACTIVE_PACKAGE,
            });
        }
        await request(app.getHttpServer())
          .post(`/payment/packages/${purchase.id}/refund-request`)
          .send({ refundMethod: 'WALLET' })
          .expect(kind === 'foreign' ? 404 : 422);
        expect(await balance()).toBe('50000.00');
        expect(
          await db
            .getRepository(Transaction)
            .countBy({ userId, type: TransactionType.REFUND }),
        ).toBe(0);
        if (kind === 'foreign')
          await db
            .getRepository(User)
            .delete(
              (
                await db
                  .getRepository(UserPackage)
                  .findOneByOrFail({ id: purchase.id })
              ).userId,
            );
      },
    );

    it('returns 410 for both retired APIs without changing wallets or transactions', async () => {
      await request(app.getHttpServer())
        .get('/payment/packages/me/cancellation')
        .expect(410);
      await request(app.getHttpServer())
        .post('/payment/packages/me/cancel')
        .send({ expectedRefund: '50000' })
        .expect(410);
      expect(await balance()).toBe('100000.00');
      expect(await db.getRepository(Transaction).countBy({ userId })).toBe(0);
    });

    it('runs the schema migration repeatedly and refuses destructive rollback once guest history exists', async () => {
      const runner = db.createQueryRunner();
      await runner.connect();
      try {
        const migration = new AllowGuestParkingTransactions1770000000034();
        await migration.down(runner);
        await migration.up(runner);
        await migration.up(runner);
        await payment.handleSepayWebhook(payload);
        await expect(migration.down(runner)).rejects.toThrow();
        expect(await guestTransactions()).toHaveLength(1);
        await migration.up(runner);
      } finally {
        await runner.release();
      }
    });
  },
);
