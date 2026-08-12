import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import cookieParser from 'cookie-parser';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { User } from '../src/modules/auth/data-access/user.entity';
import { UserRole } from '../src/modules/auth/util/auth.constants';
import { REDIS_CLIENT } from '../src/database/redis.module';
import Redis from 'ioredis';

interface AuthTokensBody {
  accessToken: string;
  refreshToken: string;
}

interface UserResponseBody {
  id: string;
  email: string;
  role: UserRole;
}

describe('Auth (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let redis: Redis;
  const runId = Date.now();

  function uniqueEmail(label: string): string {
    return `auth-e2e-${label}-${runId}@test.local`;
  }

  async function seedUser(
    email: string,
    password: string,
    role: UserRole,
  ): Promise<User> {
    const repository = dataSource.getRepository(User);
    const user = new User();
    user.email = email;
    user.passwordHash = await bcrypt.hash(password, 4);
    user.role = role;
    user.hoTen = null;
    user.soDienThoai = null;
    return repository.save(user);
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
    await app.init();

    dataSource = moduleFixture.get(getDataSourceToken());
    redis = moduleFixture.get(REDIS_CLIENT);
  });

  afterAll(async () => {
    await dataSource
      .getRepository(User)
      .createQueryBuilder()
      .delete()
      .where('email LIKE :pattern', {
        pattern: `auth-e2e-%-${runId}@test.local`,
      })
      .execute();
    await app.close();
    redis.disconnect();
  });

  describe('POST /auth/register', () => {
    it('creates a new user with role STUDENT and never leaks passwordHash', async () => {
      const email = uniqueEmail('register');
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email, password: 'password1' })
        .expect(201);

      const body = res.body as UserResponseBody;
      expect(body.role).toBe(UserRole.STUDENT);
      expect(res.body).not.toHaveProperty('passwordHash');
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

  describe('POST /auth/login', () => {
    const email = uniqueEmail('login');
    const password = 'password1';

    beforeAll(async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email, password })
        .expect(201);
    });

    it('rejects an incorrect password', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'wrong-password' })
        .expect(401);
    });

    it('returns access/refresh tokens in both cookies and the response body', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(201);

      const body = res.body as AuthTokensBody;
      expect(body.accessToken).toEqual(expect.any(String));
      expect(body.refreshToken).toEqual(expect.any(String));

      const cookies = res.headers['set-cookie'] as unknown as string[];
      expect(cookies.some((c) => c.startsWith('access_token='))).toBe(true);
      expect(cookies.some((c) => c.startsWith('refresh_token='))).toBe(true);
    });
  });

  describe('Route protection', () => {
    const email = uniqueEmail('guard');
    const password = 'password1';
    let accessToken: string;

    beforeAll(async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email, password })
        .expect(201);
      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(201);
      accessToken = (loginRes.body as AuthTokensBody).accessToken;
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
      expect(body.email).toBe(email);
      expect(res.body).not.toHaveProperty('passwordHash');
    });

    it('rejects an admin-only route for a student', async () => {
      await request(app.getHttpServer())
        .patch(`/auth/users/some-id/role`)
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
    const email = uniqueEmail('refresh');
    const password = 'password1';
    let refreshToken: string;

    beforeAll(async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email, password })
        .expect(201);
      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(201);
      refreshToken = (loginRes.body as AuthTokensBody).refreshToken;
    });

    it('rotates the refresh token and rejects reuse of the old one', async () => {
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
    const email = uniqueEmail('logout');
    const password = 'password1';
    let refreshToken: string;

    beforeAll(async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email, password })
        .expect(201);
      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(201);
      refreshToken = (loginRes.body as AuthTokensBody).refreshToken;
    });

    it('denylists the refresh token so it cannot be used to refresh afterwards', async () => {
      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(201);
      const accessToken = (loginRes.body as AuthTokensBody).accessToken;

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
    const email = uniqueEmail('logout-all');
    const password = 'password1';

    beforeAll(async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email, password })
        .expect(201);
    });

    it('invalidates an existing, unexpired access token', async () => {
      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(201);
      const accessToken = (loginRes.body as AuthTokensBody).accessToken;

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
      const adminEmail = uniqueEmail('admin');
      const adminPassword = 'password1';

      const registerRes = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email, password })
        .expect(201);
      const targetUserId = (registerRes.body as UserResponseBody).id;

      await seedUser(adminEmail, adminPassword, UserRole.ADMIN);

      const targetLoginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(201);
      const targetAccessToken = (targetLoginRes.body as AuthTokensBody)
        .accessToken;

      const adminLoginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: adminEmail, password: adminPassword })
        .expect(201);
      const adminAccessToken = (adminLoginRes.body as AuthTokensBody)
        .accessToken;

      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${targetAccessToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .patch(`/auth/users/${targetUserId}/role`)
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send({ role: UserRole.SECURITY })
        .expect(200);

      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${targetAccessToken}`)
        .expect(401);
    });
  });
});
