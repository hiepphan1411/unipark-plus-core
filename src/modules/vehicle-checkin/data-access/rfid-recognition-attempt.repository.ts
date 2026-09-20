import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../../../database/redis.module';

// Sau khoảng thời gian này coi như 1 lượt khách mới - tránh cộng dồn lượt quét của những
// khách khác nhau lỡ dùng lại cùng UID thẻ (thẻ dùng chung) cách nhau quá lâu.
const FAILURE_WINDOW_SECONDS = 300;

// Đếm số lần AI liên tiếp không đọc được biển số cho cùng 1 thẻ RFID, sống trong Redis (dữ
// liệu ngắn hạn, tự hết hạn nếu khách bỏ đi) - theo đúng pattern LoginSessionRepository.
@Injectable()
export class RfidRecognitionAttemptRepository {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  private countKey(cardUid: string): string {
    return `rfid-recognition-fail:${cardUid}:count`;
  }

  private imageKey(cardUid: string): string {
    return `rfid-recognition-fail:${cardUid}:image`;
  }

  async registerFailure(
    cardUid: string,
    lastImage: string | null,
  ): Promise<number> {
    const count = await this.redis.incr(this.countKey(cardUid));
    await this.redis.expire(this.countKey(cardUid), FAILURE_WINDOW_SECONDS);
    if (lastImage) {
      await this.redis.set(
        this.imageKey(cardUid),
        lastImage,
        'EX',
        FAILURE_WINDOW_SECONDS,
      );
    }
    return count;
  }

  getLastImage(cardUid: string): Promise<string | null> {
    return this.redis.get(this.imageKey(cardUid));
  }

  async clear(cardUid: string): Promise<void> {
    await this.redis.del(this.countKey(cardUid), this.imageKey(cardUid));
  }
}
