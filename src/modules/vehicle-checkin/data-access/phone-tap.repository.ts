import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../../../database/redis.module';
import type { GateDirection } from '../dto/gate-monitor-event.dto';
import type { PhoneTapResultDto } from '../dto/phone-tap.dto';
import { PHONE_TAP_RESULT_TTL_SECONDS } from '../util/vehicle-checkin.constants';

/** WAITING: đã cấp mã, chờ chạm. PROCESSING: đầu đọc đã nhận mã. DONE: có kết quả. */
export type PhoneTapStage = 'WAITING' | 'PROCESSING' | 'DONE';

export interface PhoneTapRecord {
  userId: number;
  stage: PhoneTapStage;
  direction: GateDirection | null;
  /** Lượt chạm gần nhất bị trả về vì làn đang bận - mã vẫn còn, khách chạm lại được. */
  notice: 'GATE_BUSY' | null;
  result: PhoneTapResultDto | null;
}

const TOKEN_KEY = (token: string) => `phone-tap:token:${token}`;
const STATUS_KEY = (token: string) => `phone-tap:status:${token}`;
const USER_KEY = (userId: number) => `phone-tap:user:${userId}`;

// Lấy và xoá trong cùng một lệnh: hai đầu đọc cùng nhận một mã thì chỉ một bên đổi được
const CLAIM_SCRIPT = `
local value = redis.call("get", KEYS[1])
if value then
  redis.call("del", KEYS[1])
end
return value
`;

/**
 * Mã lượt chạm điện thoại (Redis, ngắn hạn): cấp khi khách bấm "Bắt đầu chạm", đổi ra tài khoản
 * đúng MỘT lần khi đầu đọc gửi lên, kết quả giữ thêm một lúc để app hỏi.
 */
@Injectable()
export class PhoneTapRepository {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  /** Mỗi tài khoản chỉ một mã đang chờ: bấm "Bắt đầu chạm" lần nữa thì mã cũ bị huỷ. */
  async arm(userId: number, token: string, ttlSeconds: number): Promise<void> {
    const previous = await this.redis.get(USER_KEY(userId));
    const record: PhoneTapRecord = {
      userId,
      stage: 'WAITING',
      direction: null,
      notice: null,
      result: null,
    };
    const tx = this.redis.multi();
    if (previous) {
      tx.del(TOKEN_KEY(previous), STATUS_KEY(previous));
    }
    tx.set(TOKEN_KEY(token), String(userId), 'EX', ttlSeconds)
      .set(STATUS_KEY(token), JSON.stringify(record), 'EX', ttlSeconds)
      .set(USER_KEY(userId), token, 'EX', ttlSeconds);
    await tx.exec();
  }

  /** Đổi mã ra tài khoản và huỷ mã ngay - null nếu mã giả, đã dùng hoặc hết hạn. */
  async claim(token: string, direction: GateDirection): Promise<number | null> {
    const value = (await this.redis.eval(CLAIM_SCRIPT, 1, TOKEN_KEY(token))) as
      string | null;
    const userId = value ? Number(value) : NaN;
    if (!Number.isInteger(userId)) {
      return null;
    }
    await this.writeStatus(token, {
      userId,
      stage: 'PROCESSING',
      direction,
      notice: null,
      result: null,
    });
    await this.redis.del(USER_KEY(userId));
    return userId;
  }

  async saveResult(
    token: string,
    userId: number,
    direction: GateDirection,
    result: PhoneTapResultDto,
  ): Promise<void> {
    await this.writeStatus(token, {
      userId,
      stage: 'DONE',
      direction,
      notice: null,
      result,
    });
  }

  /** Làn bận: mã chưa bị dùng, chỉ ghi chú để app nhắc khách chạm lại sau. */
  async markBusy(token: string, direction: GateDirection): Promise<void> {
    const record = await this.getStatus(token);
    if (!record || record.stage !== 'WAITING') {
      return;
    }
    const ttl = await this.redis.ttl(STATUS_KEY(token));
    if (ttl <= 0) {
      return;
    }
    await this.redis.set(
      STATUS_KEY(token),
      JSON.stringify({ ...record, direction, notice: 'GATE_BUSY' }),
      'EX',
      ttl,
    );
  }

  async getStatus(token: string): Promise<PhoneTapRecord | null> {
    const raw = await this.redis.get(STATUS_KEY(token));
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw) as PhoneTapRecord;
    } catch {
      return null;
    }
  }

  /** Khách rời màn chạm: huỷ mã còn đang chờ (mã đã được đầu đọc nhận thì giữ nguyên). */
  async cancel(token: string, userId: number): Promise<void> {
    const record = await this.getStatus(token);
    if (!record || record.userId !== userId || record.stage !== 'WAITING') {
      return;
    }
    await this.redis.del(TOKEN_KEY(token), STATUS_KEY(token), USER_KEY(userId));
  }

  private async writeStatus(
    token: string,
    record: PhoneTapRecord,
  ): Promise<void> {
    await this.redis.set(
      STATUS_KEY(token),
      JSON.stringify(record),
      'EX',
      PHONE_TAP_RESULT_TTL_SECONDS,
    );
  }
}
