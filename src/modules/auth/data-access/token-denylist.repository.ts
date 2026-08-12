import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../../../database/redis.module';
import {
  REFRESH_DENYLIST_KEY_PREFIX,
  USER_TOKEN_VERSION_CACHE_TTL_SECONDS,
  USER_TOKEN_VERSION_KEY_PREFIX,
} from '../util/auth.constants';

@Injectable()
export class TokenDenylistRepository {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async denylistRefreshToken(jti: string, ttlSeconds: number): Promise<void> {
    if (ttlSeconds <= 0) {
      return;
    }
    await this.redis.set(
      `${REFRESH_DENYLIST_KEY_PREFIX}${jti}`,
      '1',
      'EX',
      ttlSeconds,
    );
  }

  async isRefreshTokenDenylisted(jti: string): Promise<boolean> {
    const exists = await this.redis.exists(
      `${REFRESH_DENYLIST_KEY_PREFIX}${jti}`,
    );
    return exists === 1;
  }

  async getCachedTokenVersion(userId: string): Promise<number | null> {
    const value = await this.redis.get(
      `${USER_TOKEN_VERSION_KEY_PREFIX}${userId}`,
    );
    return value === null ? null : Number(value);
  }

  async setCachedTokenVersion(
    userId: string,
    tokenVersion: number,
  ): Promise<void> {
    await this.redis.set(
      `${USER_TOKEN_VERSION_KEY_PREFIX}${userId}`,
      tokenVersion.toString(),
      'EX',
      USER_TOKEN_VERSION_CACHE_TTL_SECONDS,
    );
  }
}
