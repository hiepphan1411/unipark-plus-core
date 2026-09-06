import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import cookieParser from 'cookie-parser';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types';
import Redis from 'ioredis';
import { AppModule } from '../src/app.module';
import { User } from '../src/modules/auth/data-access/user.entity';
import { TrustedDevice } from '../src/modules/auth/data-access/trusted-device.entity';
import { OtpCode } from '../src/modules/auth/data-access/otp-code.entity';
import { EmailService } from '../src/modules/auth/feature/email.service';
import { UserRole } from '../src/modules/auth/util/auth.constants';
import { REDIS_CLIENT } from '../src/database/redis.module';

interface AuthTokensBody {
  status: string;
  accessToken: string;
  refreshToken: string;
  loginSessionId?: string;
}

interface UserResponseBody {
  id: number;
  email: string;
  role: UserRole;
  emailVerified: boolean;
}

// EmailService (SMTP thật) được thay bằng bản giả lập ghi lại OTP đã "gửi" cho từng email -
// đây là cách chuẩn để test luồng phụ thuộc email mà không cần hộp thư/SMTP thật (tương tự
// cách PaymentModule test webhook mà không cần SePay thật).
function createFakeEmailService() {
  const verificationOtpByEmail = new Map<string, string>();
  const passwordResetOtpByEmail = new Map<string, string>();
  const newDeviceOtpByEmail = new Map<string, string>();

  return {
    fakeEmailService: {
      sendEmailVerificationOtp: jest.fn((to: string, otp: string) => {
        verificationOtpByEmail.set(to, otp);
        return Promise.resolve();
      }),
      sendPasswordResetOtp: jest.fn((to: string, otp: string) => {
        passwordResetOtpByEmail.set(to, otp);
        return Promise.resolve();
      }),
      sendNewDeviceLoginOtp: jest.fn((to: string, otp: string) => {
        newDeviceOtpByEmail.set(to, otp);
        return Promise.resolve();
      }),
      sendPasswordChangedConfirmation: jest.fn().mockResolvedValue(undefined),
      sendNewDeviceLoginAlert: jest.fn().mockResolvedValue(undefined),
    },
    verificationOtpByEmail,
    passwordResetOtpByEmail,
    newDeviceOtpByEmail,
  };
}

describe('Auth (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let redis: Redis;
  const runId = Date.now();

  const {
    fakeEmailService,
    verificationOtpByEmail,
    passwordResetOtpByEmail,
    newDeviceOtpByEmail,
  } = createFakeEmailService();

  function uniqueEmail(label: string): string {
    return `auth-e2e-${label}-${runId}@test.local`;
  }

  function deviceFingerprintFor(label: string): string {
    return `device-fp-${label}-${runId}`;
  }

  // Bỏ qua toàn bộ scaffold (register/verify-email/trust-device) khi test không tập trung
  // vào chính các luồng đó - chèn thẳng user đã emailVerified + 1 thiết bị tin cậy sẵn có.
  async function seedTrustedUser(
    email: string,
    password: string,
    role: UserRole,
    deviceFingerprint: string,
  ): Promise<User> {
    const user = new User();
    user.email = email;
    user.pwdHash = await bcrypt.hash(password, 4);
    user.role = role;
    user.fullName = null;
    user.phoneNumber = null;
    user.emailVerified = true;
    const saved = await dataSource.getRepository(User).save(user);

    const device = new TrustedDevice();
    device.userId = saved.id;
    device.deviceFingerprint = deviceFingerprint;
    device.deviceName = 'seed-device';
    device.lastUsedAt = new Date();
    await dataSource.getRepository(TrustedDevice).save(device);

    return saved;
  }

  async function loginTrusted(
    email: string,
    password: string,
    deviceFingerprint: string,
  ): Promise<AuthTokensBody> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password, deviceFingerprint })
      .expect(201);
    return res.body as AuthTokensBody;
  }

  // Đăng ký + xác thực email + hoàn tất luồng thiết bị mới bằng đúng API thật (dùng OTP giả
  // lập được EmailService "gửi") - trả về token của lần đăng nhập đầu tiên trên thiết bị đó.
  async function registerVerifyAndLogin(label: string): Promise<{
    email: string;
    password: string;
    deviceFingerprint: string;
    tokens: AuthTokensBody;
  }> {
    const email = uniqueEmail(label);
    const password = 'password1';
    const deviceFingerprint = deviceFingerprintFor(label);

    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email, password })
      .expect(201);

    const verificationOtp = verificationOtpByEmail.get(email)!;
    await request(app.getHttpServer())
      .post('/auth/verify-email')
      .send({ email, otp: verificationOtp })
      .expect(201);

    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password, deviceFingerprint })
      .expect(201);
    const loginBody = loginRes.body as AuthTokensBody;
    expect(loginBody.status).toBe('NEW_DEVICE_OTP_REQUIRED');

    const deviceOtp = newDeviceOtpByEmail.get(email)!;
    const verifyRes = await request(app.getHttpServer())
      .post('/auth/login/verify-device-otp')
      .send({ loginSessionId: loginBody.loginSessionId, otp: deviceOtp })
      .expect(201);

    return {
      email,
      password,
      deviceFingerprint,
      tokens: verifyRes.body as AuthTokensBody,
    };
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(EmailService)
      .useValue(fakeEmailService)
      .compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();

    dataSource = moduleFixture.get(getDataSourceToken());
    redis = moduleFixture.get(REDIS_CLIENT);
  });

  afterAll(async () => {
    const pattern = `auth-e2e-%-${runId}@test.local`;
    const users = await dataSource
      .getRepository(User)
      .createQueryBuilder('user')
      .where('user.email LIKE :pattern', { pattern })
      .getMany();
    const userIds = users.map((u) => u.id);

    if (userIds.length > 0) {
      await dataSource
        .getRepository(OtpCode)
        .createQueryBuilder()
        .delete()
        .where('userId IN (:...userIds)', { userIds })
        .execute();
      await dataSource
        .getRepository(TrustedDevice)
        .createQueryBuilder()
        .delete()
        .where('userId IN (:...userIds)', { userIds })
        .execute();
    }
    await dataSource
      .getRepository(User)
      .createQueryBuilder()
      .delete()
      .where('email LIKE :pattern', { pattern })
      .execute();

    await app.close();
    redis.disconnect();
  });

  describe('POST /auth/register', () => {
    it('creates a new user with role STUDENT, emailVerified=false, and never leaks pwdHash', async () => {
      const email = uniqueEmail('register');
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email, password: 'password1' })
        .expect(201);

      const body = res.body as UserResponseBody;
      expect(body.role).toBe(UserRole.STUDENT);
      expect(body.emailVerified).toBe(false);
      expect(res.body).not.toHaveProperty('pwdHash');
      expect(verificationOtpByEmail.get(email)).toMatch(/^\d{6}$/);
    });

    it('rejects a duplicate email', async () => {
      const email = uniqueEmail('dup');
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email, password: 'password1' })
        .expect(201);

      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email, password: 'password1' })
        .expect(409);
    });

    it('rejects a password shorter than 8 characters', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: uniqueEmail('short'), password: '1234567' })
        .expect(400);
    });
  });

  describe('Email verification', () => {
    it('blocks login until the email is verified, then allows it', async () => {
      const email = uniqueEmail('verify-flow');
      const password = 'password1';
      const deviceFingerprint = deviceFingerprintFor('verify-flow');

      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email, password })
        .expect(201);

      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password, deviceFingerprint })
        .expect(403);

      await request(app.getHttpServer())
        .post('/auth/verify-email')
        .send({ email, otp: '000000' })
        .expect(401);

      const otp = verificationOtpByEmail.get(email)!;
      await request(app.getHttpServer())
        .post('/auth/verify-email')
        .send({ email, otp })
        .expect(201);

      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password, deviceFingerprint })
        .expect(201);
    });
  });

  describe('New device trust', () => {
    it('requires an OTP for a new device, then remembers it for the next login', async () => {
      const { email, password, deviceFingerprint } =
        await registerVerifyAndLogin('device-trust');

      // Lần 2, cùng deviceFingerprint -> vào thẳng, không cần OTP.
      const secondLogin = await loginTrusted(
        email,
        password,
        deviceFingerprint,
      );
      expect(secondLogin.status).toBe('SUCCESS');
      expect(secondLogin.accessToken).toEqual(expect.any(String));

      // Một thiết bị khác (fingerprint khác) vẫn phải qua lại đúng luồng OTP.
      const otherFingerprint = `${deviceFingerprint}-other`;
      const otherLoginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password, deviceFingerprint: otherFingerprint })
        .expect(201);
      expect((otherLoginRes.body as AuthTokensBody).status).toBe(
        'NEW_DEVICE_OTP_REQUIRED',
      );
    });

    it('rejects a wrong device OTP', async () => {
      const email = uniqueEmail('device-wrong-otp');
      const password = 'password1';
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email, password })
        .expect(201);
      await request(app.getHttpServer())
        .post('/auth/verify-email')
        .send({ email, otp: verificationOtpByEmail.get(email) })
        .expect(201);

      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email,
          password,
          deviceFingerprint: deviceFingerprintFor('device-wrong-otp'),
        })
        .expect(201);
      const { loginSessionId } = loginRes.body as AuthTokensBody;

      await request(app.getHttpServer())
        .post('/auth/login/verify-device-otp')
        .send({ loginSessionId, otp: '000000' })
        .expect(401);
    });
  });

  describe('Route protection', () => {
    let accessToken: string;

    beforeAll(async () => {
      const { tokens } = await registerVerifyAndLogin('guard');
      accessToken = tokens.accessToken;
    });

    it('rejects a protected route with no token at all', async () => {
      await request(app.getHttpServer()).get('/auth/me').expect(401);
    });

    it('accepts a protected route via the Authorization header (no cookie)', async () => {
      const res = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      const body = res.body as UserResponseBody;
      expect(body.emailVerified).toBe(true);
      expect(res.body).not.toHaveProperty('pwdHash');
    });

    it('rejects an admin-only route for a student', async () => {
      await request(app.getHttpServer())
        .patch(`/auth/users/999999/role`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ role: UserRole.ADMIN })
        .expect(403);
    });

    it('still serves /ping and /health without a token', async () => {
      await request(app.getHttpServer()).get('/auth/ping').expect(200);
      await request(app.getHttpServer()).get('/health').expect(200);
    });
  });

  describe('POST /auth/refresh', () => {
    it('rotates the refresh token and rejects reuse of the old one', async () => {
      const { tokens } = await registerVerifyAndLogin('refresh');
      const refreshToken = tokens.refreshToken;

      const rotated = await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refreshToken })
        .expect(201);

      const rotatedBody = rotated.body as AuthTokensBody;
      expect(rotatedBody.refreshToken).not.toEqual(refreshToken);

      await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refreshToken })
        .expect(401);
    });
  });

  describe('POST /auth/logout', () => {
    it('denylists the refresh token so it cannot be used to refresh afterwards', async () => {
      const email = uniqueEmail('logout');
      const password = 'password1';
      const deviceFingerprint = deviceFingerprintFor('logout');
      await seedTrustedUser(
        email,
        password,
        UserRole.STUDENT,
        deviceFingerprint,
      );

      const loginRes = await loginTrusted(email, password, deviceFingerprint);
      const { accessToken, refreshToken } = loginRes;

      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ refreshToken })
        .expect(201);

      await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refreshToken })
        .expect(401);
    });
  });

  describe('POST /auth/logout-all', () => {
    it('invalidates an existing, unexpired access token', async () => {
      const email = uniqueEmail('logout-all');
      const password = 'password1';
      const deviceFingerprint = deviceFingerprintFor('logout-all');
      await seedTrustedUser(
        email,
        password,
        UserRole.STUDENT,
        deviceFingerprint,
      );

      const { accessToken } = await loginTrusted(
        email,
        password,
        deviceFingerprint,
      );

      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .post('/auth/logout-all')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(201);

      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(401);
    });
  });

  describe('PATCH /auth/users/:id/role', () => {
    it('changing a role bumps tokenVersion and invalidates the old access token', async () => {
      const email = uniqueEmail('role-change');
      const password = 'password1';
      const deviceFingerprint = deviceFingerprintFor('role-change');
      const adminEmail = uniqueEmail('admin');
      const adminPassword = 'password1';
      const adminDeviceFingerprint = deviceFingerprintFor('admin');

      const target = await seedTrustedUser(
        email,
        password,
        UserRole.STUDENT,
        deviceFingerprint,
      );
      await seedTrustedUser(
        adminEmail,
        adminPassword,
        UserRole.ADMIN,
        adminDeviceFingerprint,
      );

      const { accessToken: targetAccessToken } = await loginTrusted(
        email,
        password,
        deviceFingerprint,
      );
      const { accessToken: adminAccessToken } = await loginTrusted(
        adminEmail,
        adminPassword,
        adminDeviceFingerprint,
      );

      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${targetAccessToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .patch(`/auth/users/${target.id}/role`)
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send({ role: UserRole.SECURITY })
        .expect(200);

      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${targetAccessToken}`)
        .expect(401);
    });
  });

  describe('Forgot / reset password', () => {
    it('always returns the same generic success message, whether or not the email exists', async () => {
      const knownEmail = uniqueEmail('forgot-known');
      const unknownEmail = uniqueEmail('forgot-unknown-does-not-exist');
      await seedTrustedUser(
        knownEmail,
        'password1',
        UserRole.STUDENT,
        deviceFingerprintFor('forgot-known'),
      );

      const knownRes = await request(app.getHttpServer())
        .post('/auth/forgot-password')
        .send({ email: knownEmail })
        .expect(201);
      const unknownRes = await request(app.getHttpServer())
        .post('/auth/forgot-password')
        .send({ email: unknownEmail })
        .expect(201);

      expect(knownRes.body).toEqual(unknownRes.body);
      expect(passwordResetOtpByEmail.has(knownEmail)).toBe(true);
      expect(passwordResetOtpByEmail.has(unknownEmail)).toBe(false);
    });

    it('resets the password with a valid OTP and revokes the old access token', async () => {
      const email = uniqueEmail('reset-pwd');
      const oldPassword = 'password1';
      const newPassword = 'newpassword1';
      const deviceFingerprint = deviceFingerprintFor('reset-pwd');
      await seedTrustedUser(
        email,
        oldPassword,
        UserRole.STUDENT,
        deviceFingerprint,
      );

      const { accessToken: oldAccessToken } = await loginTrusted(
        email,
        oldPassword,
        deviceFingerprint,
      );

      await request(app.getHttpServer())
        .post('/auth/forgot-password')
        .send({ email })
        .expect(201);
      const otp = passwordResetOtpByEmail.get(email)!;

      await request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ email, otp: '000000', newPassword })
        .expect(401);

      await request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ email, otp, newPassword })
        .expect(201);

      // Access token phát hành trước khi đổi mật khẩu phải bị vô hiệu ngay.
      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${oldAccessToken}`)
        .expect(401);

      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: oldPassword, deviceFingerprint })
        .expect(401);
      await loginTrusted(email, newPassword, deviceFingerprint);
    });
  });

  describe('POST /auth/change-password', () => {
    it('rejects an incorrect current password without changing anything', async () => {
      const email = uniqueEmail('change-pwd-wrong');
      const password = 'password1';
      const deviceFingerprint = deviceFingerprintFor('change-pwd-wrong');
      await seedTrustedUser(
        email,
        password,
        UserRole.STUDENT,
        deviceFingerprint,
      );
      const { accessToken } = await loginTrusted(
        email,
        password,
        deviceFingerprint,
      );

      await request(app.getHttpServer())
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          currentPassword: 'wrong-password',
          newPassword: 'newpassword1',
        })
        .expect(401);
    });

    it('changes the password and re-issues a token pair for the current session', async () => {
      const email = uniqueEmail('change-pwd-ok');
      const password = 'password1';
      const newPassword = 'newpassword1';
      const deviceFingerprint = deviceFingerprintFor('change-pwd-ok');
      await seedTrustedUser(
        email,
        password,
        UserRole.STUDENT,
        deviceFingerprint,
      );
      const { accessToken: oldAccessToken } = await loginTrusted(
        email,
        password,
        deviceFingerprint,
      );

      const changeRes = await request(app.getHttpServer())
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${oldAccessToken}`)
        .send({ currentPassword: password, newPassword })
        .expect(201);
      const newAccessToken = (changeRes.body as AuthTokensBody).accessToken;

      // Token cũ (trước khi đổi) không còn dùng được, nhưng token mới vừa cấp thì dùng được ngay.
      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${oldAccessToken}`)
        .expect(401);
      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${newAccessToken}`)
        .expect(200);

      await loginTrusted(email, newPassword, deviceFingerprint);
    });
  });

  describe('Trusted devices management', () => {
    it('lists and revokes a trusted device', async () => {
      const email = uniqueEmail('devices-mgmt');
      const password = 'password1';
      const deviceFingerprint = deviceFingerprintFor('devices-mgmt');
      await seedTrustedUser(
        email,
        password,
        UserRole.STUDENT,
        deviceFingerprint,
      );
      const { accessToken } = await loginTrusted(
        email,
        password,
        deviceFingerprint,
      );

      const listRes = await request(app.getHttpServer())
        .get('/auth/trusted-devices')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      const devices = listRes.body as { id: number }[];
      expect(devices).toHaveLength(1);

      await request(app.getHttpServer())
        .delete(`/auth/trusted-devices/${devices[0].id}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      // Thiết bị đã bị thu hồi -> lần đăng nhập tiếp theo trên "thiết bị" này lại cần OTP.
      const loginAgainRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password, deviceFingerprint })
        .expect(201);
      expect((loginAgainRes.body as AuthTokensBody).status).toBe(
        'NEW_DEVICE_OTP_REQUIRED',
      );
    });

    it('returns 404 when revoking a device that does not belong to the caller', async () => {
      const email = uniqueEmail('devices-404');
      const password = 'password1';
      const deviceFingerprint = deviceFingerprintFor('devices-404');
      await seedTrustedUser(
        email,
        password,
        UserRole.STUDENT,
        deviceFingerprint,
      );
      const { accessToken } = await loginTrusted(
        email,
        password,
        deviceFingerprint,
      );

      await request(app.getHttpServer())
        .delete('/auth/trusted-devices/999999')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(404);
    });
  });
});
