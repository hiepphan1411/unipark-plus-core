import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../../../database/redis.module';
import { LOGIN_SESSION_KEY_PREFIX } from '../util/auth.constants';

export interface PendingLoginSession {
  userId: number;
  deviceFingerprint: string;
  deviceName: string | null;
}

// Trạng thái tạm thời của 1 lượt đăng nhập từ thiết bị mới, chờ xác thực OTP - sống trong Redis
// (TTL = thời hạn OTP), không cần bảng riêng trong Postgres vì đây là dữ liệu ngắn hạn, không
// cần audit lâu dài (khác với `otp_codes`/`trusted_devices`).
@Injectable()
export class LoginSessionRepository {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async create(
    session: PendingLoginSession,
    ttlSeconds: number,
  ): Promise<string> {
    const id = randomUUID();
    await this.redis.set(
      `${LOGIN_SESSION_KEY_PREFIX}${id}`,
      JSON.stringify(session),
      'EX',
      ttlSeconds,
    );
    return id;
  }

  async get(id: string): Promise<PendingLoginSession | null> {
    const raw = await this.redis.get(`${LOGIN_SESSION_KEY_PREFIX}${id}`);
    return raw ? (JSON.parse(raw) as PendingLoginSession) : null;
  }

  async delete(id: string): Promise<void> {
    await this.redis.del(`${LOGIN_SESSION_KEY_PREFIX}${id}`);
  }
}
