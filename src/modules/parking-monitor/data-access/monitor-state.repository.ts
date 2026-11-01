import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../../../database/redis.module';
import {
  CAMERA_HEARTBEAT_TTL_SECONDS,
  PARKING_MONITOR_REDIS_KEYS as KEYS,
  ZONE_STATE_TTL_SECONDS,
} from '../util/parking-monitor.constants';
import { EMPTY_TRACK_STATE, type ZoneTrackState } from '../util/tracker.util';
import type { ZoneSnapshotDto } from '../dto/zone-snapshot.dto';

export interface ZonePause {
  reason: 'DRIFT' | 'MISALIGNED';
  message: string;
  since: string;
}

export interface CameraHeartbeat {
  rssi: number | null;
  uptime: number | null;
  at: string;
}

// Trạng thái theo dõi xe chỉ cần sống ngắn hạn - để Redis giữ để backend khởi động lại vẫn nối tiếp được
@Injectable()
export class MonitorStateRepository {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async getTracks(zoneId: string): Promise<ZoneTrackState> {
    const raw = await this.redis.get(KEYS.tracks(zoneId));
    return raw ? (JSON.parse(raw) as ZoneTrackState) : EMPTY_TRACK_STATE;
  }

  async setTracks(zoneId: string, state: ZoneTrackState): Promise<void> {
    await this.redis.set(
      KEYS.tracks(zoneId),
      JSON.stringify(state),
      'EX',
      ZONE_STATE_TTL_SECONDS,
    );
  }

  async clearTracks(zoneId: string): Promise<void> {
    await this.redis.del(KEYS.tracks(zoneId), KEYS.snapshot(zoneId));
  }

  async getSnapshot(zoneId: string): Promise<ZoneSnapshotDto | null> {
    const raw = await this.redis.get(KEYS.snapshot(zoneId));
    return raw ? (JSON.parse(raw) as ZoneSnapshotDto) : null;
  }

  async setSnapshot(zoneId: string, snapshot: ZoneSnapshotDto): Promise<void> {
    await this.redis.set(
      KEYS.snapshot(zoneId),
      JSON.stringify(snapshot),
      'EX',
      ZONE_STATE_TTL_SECONDS,
    );
  }

  async getPause(zoneId: string): Promise<ZonePause | null> {
    const raw = await this.redis.get(KEYS.paused(zoneId));
    return raw ? (JSON.parse(raw) as ZonePause) : null;
  }

  async setPause(zoneId: string, pause: ZonePause | null): Promise<void> {
    if (pause) {
      await this.redis.set(KEYS.paused(zoneId), JSON.stringify(pause));
    } else {
      await this.redis.del(KEYS.paused(zoneId));
    }
  }

  async getDriftCheckedAt(zoneId: string): Promise<number> {
    return Number((await this.redis.get(KEYS.driftCheckedAt(zoneId))) ?? 0);
  }

  async setDriftCheckedAt(zoneId: string, at: number): Promise<void> {
    await this.redis.set(KEYS.driftCheckedAt(zoneId), String(at));
  }

  async setHeartbeat(cameraCode: string, hb: CameraHeartbeat): Promise<void> {
    await this.redis.set(
      KEYS.heartbeat(cameraCode),
      JSON.stringify(hb),
      'EX',
      CAMERA_HEARTBEAT_TTL_SECONDS,
    );
  }

  async clearHeartbeat(cameraCode: string): Promise<void> {
    await this.redis.del(KEYS.heartbeat(cameraCode));
  }

  async getHeartbeat(cameraCode: string): Promise<CameraHeartbeat | null> {
    const raw = await this.redis.get(KEYS.heartbeat(cameraCode));
    return raw ? (JSON.parse(raw) as CameraHeartbeat) : null;
  }

  /** true nếu được phép kiểm tra lại ngay (đặt khoá cooldown nguyên tử). */
  async acquireRecheck(
    violationId: string,
    cooldownSeconds: number,
  ): Promise<boolean> {
    const ok = await this.redis.set(
      KEYS.recheck(violationId),
      '1',
      'EX',
      cooldownSeconds,
      'NX',
    );
    return ok === 'OK';
  }
}
