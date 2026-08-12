import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { User } from '../data-access/user.entity';
import { UserRepository } from '../data-access/user.repository';
import { TokenDenylistRepository } from '../data-access/token-denylist.repository';
import {
  AuthErrorMessage,
  parseDurationToMs,
  UserRole,
} from '../util/auth.constants';

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  tokenVersion: number;
  jti: string;
  iat?: number;
  exp?: number;
}

export interface RefreshTokenPayload {
  sub: string;
  tokenVersion: number;
  jti: string;
  iat?: number;
  exp?: number;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

@Injectable()
export class TokenService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly userRepository: UserRepository,
    private readonly tokenDenylistRepository: TokenDenylistRepository,
  ) {}

  async issueTokenPair(user: User): Promise<TokenPair> {
    const accessTokenPayload: AccessTokenPayload = {
      sub: user.id,
      role: user.role,
      tokenVersion: user.tokenVersion,
      jti: randomUUID(),
    };
    const refreshTokenPayload: RefreshTokenPayload = {
      sub: user.id,
      tokenVersion: user.tokenVersion,
      jti: randomUUID(),
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(accessTokenPayload, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
        expiresIn: this.expiresInSeconds('JWT_ACCESS_EXPIRES_IN'),
      }),
      this.jwtService.signAsync(refreshTokenPayload, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
        expiresIn: this.expiresInSeconds('JWT_REFRESH_EXPIRES_IN'),
      }),
    ]);

    return { accessToken, refreshToken };
  }

  async getCurrentTokenVersion(userId: string): Promise<number> {
    const cached =
      await this.tokenDenylistRepository.getCachedTokenVersion(userId);
    if (cached !== null) {
      return cached;
    }

    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new UnauthorizedException(AuthErrorMessage.USER_NOT_FOUND);
    }

    await this.tokenDenylistRepository.setCachedTokenVersion(
      userId,
      user.tokenVersion,
    );
    return user.tokenVersion;
  }

  async isAccessTokenVersionValid(
    userId: string,
    tokenVersion: number,
  ): Promise<boolean> {
    const currentVersion = await this.getCurrentTokenVersion(userId);
    return currentVersion === tokenVersion;
  }

  async syncTokenVersionCache(
    userId: string,
    tokenVersion: number,
  ): Promise<void> {
    await this.tokenDenylistRepository.setCachedTokenVersion(
      userId,
      tokenVersion,
    );
  }

  async invalidateAllSessions(userId: string): Promise<void> {
    const newVersion = await this.userRepository.bumpTokenVersion(userId);
    if (newVersion === null) {
      return;
    }
    await this.syncTokenVersionCache(userId, newVersion);
  }

  async rotateRefreshToken(
    rawToken: string,
  ): Promise<TokenPair & { user: User }> {
    const payload = await this.verifyRefreshToken(rawToken);

    const alreadyUsed =
      await this.tokenDenylistRepository.isRefreshTokenDenylisted(payload.jti);
    if (alreadyUsed) {
      await this.invalidateAllSessions(payload.sub);
      throw new UnauthorizedException(AuthErrorMessage.INVALID_REFRESH_TOKEN);
    }

    const currentVersion = await this.getCurrentTokenVersion(payload.sub);
    if (currentVersion !== payload.tokenVersion) {
      throw new UnauthorizedException(AuthErrorMessage.INVALID_REFRESH_TOKEN);
    }

    await this.denylistToken(payload);

    const user = await this.userRepository.findById(payload.sub);
    if (!user) {
      throw new UnauthorizedException(AuthErrorMessage.USER_NOT_FOUND);
    }

    const tokens = await this.issueTokenPair(user);
    return { ...tokens, user };
  }

  async revokeRefreshToken(rawToken: string): Promise<void> {
    try {
      const payload = await this.verifyRefreshToken(rawToken);
      await this.denylistToken(payload);
    } catch {
      // Token already invalid/expired: nothing left to revoke, logout still succeeds.
    }
  }

  private async verifyRefreshToken(
    rawToken: string,
  ): Promise<RefreshTokenPayload> {
    try {
      return await this.jwtService.verifyAsync<RefreshTokenPayload>(rawToken, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException(AuthErrorMessage.INVALID_REFRESH_TOKEN);
    }
  }

  private async denylistToken(payload: RefreshTokenPayload): Promise<void> {
    const ttlSeconds = (payload.exp ?? 0) - Math.floor(Date.now() / 1000);
    await this.tokenDenylistRepository.denylistRefreshToken(
      payload.jti,
      ttlSeconds,
    );
  }

  private expiresInSeconds(envKey: string): number {
    const duration = this.configService.get<string>(envKey)!;
    return Math.floor(parseDurationToMs(duration) / 1000);
  }
}
