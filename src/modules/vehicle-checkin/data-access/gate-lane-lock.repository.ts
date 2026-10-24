import { Inject, Injectable, Logger } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../../../database/redis.module';
import type { GateDirection } from '../dto/gate-monitor-event.dto';
import { GATE_LANE_LOCK_TTL_MS } from '../util/vehicle-checkin.constants';

const KEY_PREFIX = 'gate-lane-lock:';

// Chỉ xoá khi khoá vẫn thuộc đúng người giữ - khoá đã hết hạn và bị lượt khác lấy thì giữ nguyên
const RELEASE_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
end
return 0
`;

/**
 * Khoá theo LÀN (vào/ra): tại một thời điểm mỗi làn chỉ xử lý một lượt (thẻ hoặc điện thoại),
 * đúng như làn xe thật chỉ có một xe đứng trước barrier. Hai người ở hai làn khác nhau không
 * chặn nhau; hai người cùng một làn thì người đến sau nhận GATE_BUSY ngay thay vì cùng chạy
 * camera + AI và giành nhau một lệnh mở barrier.
 *
 * Redis lỗi thì cho qua (fail-open) và ghi log: cổng vật lý vẫn chỉ phục vụ một xe một lúc,
 * và barrier chỉ mở khi biển số khớp - mất khoá không bằng mất luôn khả năng ra vào.
 */
@Injectable()
export class GateLaneLockRepository {
  private readonly logger = new Logger(GateLaneLockRepository.name);

  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async acquire(
    direction: GateDirection,
    owner: string,
    ttlMs: number = GATE_LANE_LOCK_TTL_MS,
  ): Promise<boolean> {
    try {
      const result = await this.redis.set(
        `${KEY_PREFIX}${direction}`,
        owner,
        'PX',
        ttlMs,
        'NX',
      );
      return result === 'OK';
    } catch (error) {
      this.logger.warn(
        `Khong khoa duoc lan ${direction} (Redis loi: ${(error as Error).message}) - cho qua`,
      );
      return true;
    }
  }

  async release(direction: GateDirection, owner: string): Promise<void> {
    try {
      await this.redis.eval(
        RELEASE_SCRIPT,
        1,
        `${KEY_PREFIX}${direction}`,
        owner,
      );
    } catch (error) {
      this.logger.warn(
        `Khong nha duoc khoa lan ${direction}: ${(error as Error).message} - khoa tu het han sau TTL`,
      );
    }
  }
}
