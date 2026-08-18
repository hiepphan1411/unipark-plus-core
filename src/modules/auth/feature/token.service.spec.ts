import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { TokenService } from './token.service';
import { User } from '../data-access/user.entity';
import { UserRepository } from '../data-access/user.repository';
import { TokenDenylistRepository } from '../data-access/token-denylist.repository';
import { UserRole, UserStatus } from '../util/auth.constants';

const TEST_ENV: Record<string, string> = {
  JWT_ACCESS_SECRET: 'test-access-secret',
  JWT_ACCESS_EXPIRES_IN: '15m',
  JWT_REFRESH_SECRET: 'test-refresh-secret',
  JWT_REFRESH_EXPIRES_IN: '30d',
};

class InMemoryTokenDenylistRepository {
  private readonly denylist = new Set<string>();
  private readonly tokenVersions = new Map<number, number>();

  async denylistRefreshToken(jti: string, ttlSeconds: number): Promise<void> {
    if (ttlSeconds <= 0) return;
    this.denylist.add(jti);
    return Promise.resolve();
  }

  async isRefreshTokenDenylisted(jti: string): Promise<boolean> {
    return Promise.resolve(this.denylist.has(jti));
  }

  async getCachedTokenVersion(userId: number): Promise<number | null> {
    return Promise.resolve(this.tokenVersions.get(userId) ?? null);
  }

  async setCachedTokenVersion(
    userId: number,
    tokenVersion: number,
  ): Promise<void> {
    this.tokenVersions.set(userId, tokenVersion);
    return Promise.resolve();
  }
}

function buildTestUser(overrides: Partial<User> = {}): User {
  const user = new User();
  user.id = 1;
  user.userIdNumber = null;
  user.email = 'student@test.com';
  user.pwdHash = 'hashed';
  user.role = UserRole.STUDENT;
  user.status = UserStatus.ACTIVE;
  user.fullName = null;
  user.phoneNumber = null;
  user.tokenVersion = 0;
  user.reputationPoint = 0;
  user.isDelete = false;
  user.createdAt = new Date();
  user.updatedAt = new Date();
  return Object.assign(user, overrides);
}

describe('TokenService', () => {
  let tokenService: TokenService;
  let denylistRepository: InMemoryTokenDenylistRepository;
  let users: Map<number, User>;
  let userRepository: jest.Mocked<
    Pick<UserRepository, 'findById' | 'bumpTokenVersion'>
  >;

  beforeEach(() => {
    users = new Map();
    users.set(1, buildTestUser());

    userRepository = {
      findById: jest.fn((id: number) => Promise.resolve(users.get(id) ?? null)),
      bumpTokenVersion: jest.fn((id: number) => {
        const user = users.get(id);
        if (!user) return Promise.resolve(null);
        user.tokenVersion += 1;
        return Promise.resolve(user.tokenVersion);
      }),
    };

    denylistRepository = new InMemoryTokenDenylistRepository();

    const configService = {
      get: (key: string) => TEST_ENV[key],
    } as ConfigService;

    tokenService = new TokenService(
      new JwtService(),
      configService,
      userRepository as unknown as UserRepository,
      denylistRepository as unknown as TokenDenylistRepository,
    );
  });

  it('issues an access/refresh pair with distinct tokens', async () => {
    const user = users.get(1)!;
    const tokens = await tokenService.issueTokenPair(user);

    expect(tokens.accessToken).toEqual(expect.any(String));
    expect(tokens.refreshToken).toEqual(expect.any(String));
    expect(tokens.accessToken).not.toEqual(tokens.refreshToken);
  });

  it('rotates a valid refresh token and issues a new pair', async () => {
    const user = users.get(1)!;
    const first = await tokenService.issueTokenPair(user);

    const rotated = await tokenService.rotateRefreshToken(first.refreshToken);

    expect(rotated.refreshToken).not.toEqual(first.refreshToken);
    expect(rotated.accessToken).not.toEqual(first.accessToken);
    expect(rotated.user.id).toEqual(user.id);
  });

  it('rejects reuse of an already-rotated refresh token and bumps tokenVersion', async () => {
    const user = users.get(1)!;
    const first = await tokenService.issueTokenPair(user);

    await tokenService.rotateRefreshToken(first.refreshToken);

    await expect(
      tokenService.rotateRefreshToken(first.refreshToken),
    ).rejects.toThrow(UnauthorizedException);

    expect(userRepository.bumpTokenVersion).toHaveBeenCalledWith(user.id);
    expect(users.get(user.id)!.tokenVersion).toBe(1);
  });

  it('rejects a refresh token whose tokenVersion no longer matches', async () => {
    const user = users.get(1)!;
    const tokens = await tokenService.issueTokenPair(user);

    await tokenService.invalidateAllSessions(user.id);

    await expect(
      tokenService.rotateRefreshToken(tokens.refreshToken),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('denylists the refresh token on revoke so it can no longer be rotated', async () => {
    const user = users.get(1)!;
    const tokens = await tokenService.issueTokenPair(user);

    await tokenService.revokeRefreshToken(tokens.refreshToken);

    await expect(
      tokenService.rotateRefreshToken(tokens.refreshToken),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('validates access token version against the current version', async () => {
    const user = users.get(1)!;

    await expect(
      tokenService.isAccessTokenVersionValid(user.id, 0),
    ).resolves.toBe(true);

    await tokenService.invalidateAllSessions(user.id);

    await expect(
      tokenService.isAccessTokenVersionValid(user.id, 0),
    ).resolves.toBe(false);
  });
});
