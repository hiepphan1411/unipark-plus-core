import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../../../database/redis.module';
import {
  ACCOUNT_REF_KEY_PREFIX,
  ACCOUNT_REF_TTL_SECONDS,
  REGISTRATION_TOKEN_KEY_PREFIX,
  REGISTRATION_TOKEN_TTL_SECONDS,
} from '../util/auth.constants';

/**
 * Hai loại "vé tạm" ngắn hạn của luồng xác thực nhiều bước, sống trong Redis
 * cùng kiểu với LoginSessionRepository (dữ liệu ngắn hạn, không cần audit):
 *
 * - accountRef: đại diện cho 1 tài khoản vừa tìm thấy ở bước "quên mật khẩu".
 *   Client cầm chuỗi ngẫu nhiên này thay vì userId thật, nên không thể dò
 *   (enumerate) userId của người khác từ màn chọn tài khoản.
 * - registrationToken: cấp sau khi OTP đăng ký hợp lệ, cho phép đặt mật khẩu
 *   ở bước kế tiếp mà không phải gửi lại OTP.
 */
@Injectable()
export class AuthFlowSessionRepository {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async createAccountRef(userId: number): Promise<string> {
    const ref = randomUUID();
    await this.redis.set(
      `${ACCOUNT_REF_KEY_PREFIX}${ref}`,
      String(userId),
      'EX',
      ACCOUNT_REF_TTL_SECONDS,
    );
    return ref;
  }

  async getAccountRef(ref: string): Promise<number | null> {
    const raw = await this.redis.get(`${ACCOUNT_REF_KEY_PREFIX}${ref}`);
    return raw ? Number(raw) : null;
  }

  async deleteAccountRef(ref: string): Promise<void> {
    await this.redis.del(`${ACCOUNT_REF_KEY_PREFIX}${ref}`);
  }

  async createRegistrationToken(userId: number): Promise<string> {
    const token = randomUUID();
    await this.redis.set(
      `${REGISTRATION_TOKEN_KEY_PREFIX}${token}`,
      String(userId),
      'EX',
      REGISTRATION_TOKEN_TTL_SECONDS,
    );
    return token;
  }

  async getRegistrationToken(token: string): Promise<number | null> {
    const raw = await this.redis.get(
      `${REGISTRATION_TOKEN_KEY_PREFIX}${token}`,
    );
    return raw ? Number(raw) : null;
  }

  async deleteRegistrationToken(token: string): Promise<void> {
    await this.redis.del(`${REGISTRATION_TOKEN_KEY_PREFIX}${token}`);
  }
}
