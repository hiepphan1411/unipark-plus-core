import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import { io, Socket } from 'socket.io-client';
import type { AddressInfo, Server } from 'node:net';
import Redis from 'ioredis';
import { AppModule } from '../src/app.module';
import { User } from '../src/modules/auth/data-access/user.entity';
import { Wallet } from '../src/modules/payment/data-access/wallet.entity';
import { Transaction } from '../src/modules/payment/data-access/transaction.entity';
import { ServicePackage } from '../src/modules/payment/data-access/service-package.entity';
import { PaymentService } from '../src/modules/payment/feature/payment.service';
import { SepayWebhookPayloadDto } from '../src/modules/payment/dto/sepay-webhook-payload.dto';
import {
  TransactionStatus,
  TransactionType,
} from '../src/modules/payment/util/payment.constants';
import { REDIS_CLIENT } from '../src/database/redis.module';

interface AuthTokensBody {
  accessToken: string;
  refreshToken: string;
}
interface RegisterResponseBody {
  id: number;
}
interface TopupResponseBody {
  referenceCode: string;
  amount: number;
  qrCode: string;
}
interface WalletResponseBody {
  balance: string;
  updatedAt: string;
}
interface TransactionListItem {
  status: TransactionStatus;
  type: TransactionType;
}
interface TransactionListResponseBody {
  items: TransactionListItem[];
  total: number;
}

describe('Payment (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let redis: Redis;
  let paymentService: PaymentService;
  const runId = Date.now();

  const SEPAY_API_KEY =
    process.env.SEPAY_WEBHOOK_API_KEY ?? 'changeme-sepay-key';
  let sepayIdSeq = 1_000_000_000 + runId;
  const nextSepayId = () => sepayIdSeq++;

  function uniqueEmail(label: string): string {
    return `payment-e2e-${label}-${runId}@test.local`;
  }

  async function registerAndLogin(
    label: string,
  ): Promise<{ accessToken: string; userId: number }> {
    const email = uniqueEmail(label);
    const password = 'password1';

    const registerRes = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email, password })
      .expect(201);

    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(201);

    return {
      accessToken: (loginRes.body as AuthTokensBody).accessToken,
      userId: (registerRes.body as RegisterResponseBody).id,
    };
  }

  function buildWebhookHttpBody(referenceCode: string, amount: number) {
    return {
      id: nextSepayId(),
      gateway: 'TestBank',
      transactionDate: new Date().toISOString(),
      accountNumber: '0123456789',
      code: null,
      content: `CHUYEN TIEN ${referenceCode} NOI DUNG`,
      transferType: 'in',
      transferAmount: amount,
      accumulated: amount,
      subAccount: null,
      referenceCode: `FT-TEST-${nextSepayId()}`,
      description: 'e2e test',
    };
  }

  function buildFakeWebhookPayload(
    referenceCode: string,
    amount: number,
  ): SepayWebhookPayloadDto {
    return Object.assign(
      new SepayWebhookPayloadDto(),
      buildWebhookHttpBody(referenceCode, amount),
    );
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    // listen(0) thay vì chỉ init(): cần server thật đang lắng nghe để test WebSocket
    // kết nối qua socket.io-client — supertest vẫn hoạt động bình thường với server đã listen.
    await app.listen(0);

    dataSource = moduleFixture.get(getDataSourceToken());
    redis = moduleFixture.get(REDIS_CLIENT);
    paymentService = moduleFixture.get(PaymentService);
  });

  afterAll(async () => {
    const emailPattern = `payment-e2e-%-${runId}@test.local`;
    await dataSource.query(
      `DELETE FROM transactions WHERE "walletId" IN (
         SELECT w.id FROM wallets w JOIN users u ON u.id = w."userId" WHERE u.email LIKE $1
       )`,
      [emailPattern],
    );
    await dataSource.query(
      `DELETE FROM wallets WHERE "userId" IN (SELECT id FROM users WHERE email LIKE $1)`,
      [emailPattern],
    );
    await dataSource
      .getRepository(User)
      .createQueryBuilder()
      .delete()
      .where('email LIKE :pattern', { pattern: emailPattern })
      .execute();

    await app.close();
    redis.disconnect();
  });

  describe('POST /payment/topup + POST /payment/sepay-webhook', () => {
    it('generates a VietQR top-up request and credits the wallet once a matching webhook arrives', async () => {
      const { accessToken } = await registerAndLogin('topup-valid');

      const topupRes = await request(app.getHttpServer())
        .post('/payment/topup')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ amount: 50000 })
        .expect(201);
      const topup = topupRes.body as TopupResponseBody;
      expect(topup.referenceCode).toMatch(/^UP[0-9A-Z]{8}$/);
      expect(topup.qrCode).toMatch(/^data:image\/png;base64,/);

      await request(app.getHttpServer())
        .post('/payment/sepay-webhook')
        .set('Authorization', `Apikey ${SEPAY_API_KEY}`)
        .send(buildWebhookHttpBody(topup.referenceCode, 50000))
        .expect(200);

      const walletRes = await request(app.getHttpServer())
        .get('/payment/wallet')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      expect((walletRes.body as WalletResponseBody).balance).toBe('50000.00');

      const historyRes = await request(app.getHttpServer())
        .get('/payment/transactions')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      const history = historyRes.body as TransactionListResponseBody;
      expect(history.total).toBe(1);
      expect(history.items[0].status).toBe(TransactionStatus.SUCCESS);
      expect(history.items[0].type).toBe(TransactionType.TOPUP);
    });

    it('does not double-credit when the exact same webhook (same id) is delivered twice', async () => {
      const { accessToken } = await registerAndLogin('topup-dup');
      const topupRes = await request(app.getHttpServer())
        .post('/payment/topup')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ amount: 20000 })
        .expect(201);
      const { referenceCode } = topupRes.body as TopupResponseBody;
      const webhookBody = buildWebhookHttpBody(referenceCode, 20000);

      await request(app.getHttpServer())
        .post('/payment/sepay-webhook')
        .set('Authorization', `Apikey ${SEPAY_API_KEY}`)
        .send(webhookBody)
        .expect(200);
      await request(app.getHttpServer())
        .post('/payment/sepay-webhook')
        .set('Authorization', `Apikey ${SEPAY_API_KEY}`)
        .send(webhookBody)
        .expect(200);

      const walletRes = await request(app.getHttpServer())
        .get('/payment/wallet')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      expect((walletRes.body as WalletResponseBody).balance).toBe('20000.00');
    });

    it('rejects a webhook with a missing or wrong API key and leaves the wallet untouched', async () => {
      const { accessToken } = await registerAndLogin('topup-badkey');
      const topupRes = await request(app.getHttpServer())
        .post('/payment/topup')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ amount: 30000 })
        .expect(201);
      const { referenceCode } = topupRes.body as TopupResponseBody;
      const webhookBody = buildWebhookHttpBody(referenceCode, 30000);

      await request(app.getHttpServer())
        .post('/payment/sepay-webhook')
        .send(webhookBody)
        .expect(401);
      await request(app.getHttpServer())
        .post('/payment/sepay-webhook')
        .set('Authorization', 'Apikey wrong-key')
        .send(webhookBody)
        .expect(401);

      const walletRes = await request(app.getHttpServer())
        .get('/payment/wallet')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      expect((walletRes.body as WalletResponseBody).balance).toBe('0.00');
    });
  });

  describe('POST /payment/dev/simulate-topup (luồng dev test không qua SePay)', () => {
    it('credits the wallet exactly like handling a real webhook, with no bank transfer involved', async () => {
      const { accessToken } = await registerAndLogin('dev-simulate');
      const topupRes = await request(app.getHttpServer())
        .post('/payment/topup')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ amount: 15000 })
        .expect(201);
      const { referenceCode } = topupRes.body as TopupResponseBody;

      await request(app.getHttpServer())
        .post('/payment/dev/simulate-topup')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ referenceCode })
        .expect(201);

      const walletRes = await request(app.getHttpServer())
        .get('/payment/wallet')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      expect((walletRes.body as WalletResponseBody).balance).toBe('15000.00');
    });
  });

  describe('PaymentService.deductFromWallet (4.2 — trừ tiền checkout, gọi nội bộ)', () => {
    it('throws when the balance is insufficient and leaves the wallet/transactions untouched', async () => {
      const { userId } = await registerAndLogin('deduct-insufficient');

      await expect(
        paymentService.deductFromWallet(userId, 10000, 1),
      ).rejects.toThrow();

      const wallet = await dataSource
        .getRepository(Wallet)
        .findOne({ where: { userId } });
      expect(wallet?.balance).toBe('0.00');

      const transactions = await dataSource
        .getRepository(Transaction)
        .find({ where: { walletId: wallet!.id } });
      expect(transactions).toHaveLength(0);
    });

    it('under concurrent calls that together exceed the balance, only one deduction succeeds', async () => {
      const { userId } = await registerAndLogin('deduct-race');
      const topup = await paymentService.createTopupRequest(userId, {
        amount: 10000,
      });
      await paymentService.handleSepayWebhook(
        buildFakeWebhookPayload(topup.referenceCode, 10000),
      );

      const results = await Promise.allSettled([
        paymentService.deductFromWallet(userId, 8000, 1),
        paymentService.deductFromWallet(userId, 8000, 2),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      const wallet = await dataSource
        .getRepository(Wallet)
        .findOne({ where: { userId } });
      // 10000 - 8000 = 2000: không có chuyện cả 2 lần trừ đều thành công (số dư âm).
      expect(wallet?.balance).toBe('2000.00');
    });
  });

  describe('POST /payment/packages/:packageId/purchase (4.4)', () => {
    it('debits the wallet for the package price and records a PACKAGE_PURCHASE transaction', async () => {
      const { accessToken, userId } = await registerAndLogin('purchase-pkg');
      const servicePackage = await dataSource
        .getRepository(ServicePackage)
        .findOneOrFail({ where: { isActive: true } });

      const topup = await paymentService.createTopupRequest(userId, {
        amount: Number(servicePackage.price) + 10000,
      });
      await paymentService.handleSepayWebhook(
        buildFakeWebhookPayload(
          topup.referenceCode,
          Number(servicePackage.price) + 10000,
        ),
      );

      await request(app.getHttpServer())
        .post(`/payment/packages/${servicePackage.id}/purchase`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(201);

      const walletRes = await request(app.getHttpServer())
        .get('/payment/wallet')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      expect((walletRes.body as WalletResponseBody).balance).toBe('10000.00');
    });

    it('returns 404 for a non-existent package', async () => {
      const { accessToken } = await registerAndLogin('purchase-404');
      await request(app.getHttpServer())
        .post('/payment/packages/999999/purchase')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(404);
    });
  });

  describe('WebSocket /ws/wallet — cập nhật số dư theo thời gian thực', () => {
    it('pushes a wallet:update event right after a deduction succeeds', async () => {
      const { accessToken, userId } = await registerAndLogin('ws-update');
      const topup = await paymentService.createTopupRequest(userId, {
        amount: 5000,
      });
      await paymentService.handleSepayWebhook(
        buildFakeWebhookPayload(topup.referenceCode, 5000),
      );

      const port = ((app.getHttpServer() as Server).address() as AddressInfo)
        .port;
      const socket: Socket = io(`http://127.0.0.1:${port}/ws/wallet`, {
        auth: { token: accessToken },
        transports: ['websocket'],
      });

      try {
        await new Promise<void>((resolve, reject) => {
          socket.on('connect', resolve);
          socket.on('connect_error', reject);
        });

        const updateEventPromise = new Promise<{ balance: string }>(
          (resolve) => {
            socket.on('wallet:update', resolve);
          },
        );

        await paymentService.deductFromWallet(userId, 2000, 1);

        const event = await updateEventPromise;
        expect(event.balance).toBe('3000.00');
      } finally {
        socket.close();
      }
    }, 15000);
  });
});
