import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { DevicePlatform } from '../util/notification.constants';
import { UserFcmToken } from './user-fcm-token.entity';

@Injectable()
export class UserFcmTokenRepository {
  constructor(
    @InjectRepository(UserFcmToken)
    private readonly repository: Repository<UserFcmToken>,
  ) {}

  findByToken(fcmToken: string): Promise<UserFcmToken | null> {
    return this.repository.findOne({ where: { fcmToken } });
  }

  findAllByUserId(userId: number): Promise<UserFcmToken[]> {
    return this.repository.find({
      where: { userId },
      order: { lastUsedAt: 'DESC' },
    });
  }

  create(data: Partial<UserFcmToken>): Promise<UserFcmToken> {
    const entity = this.repository.create(data);
    return this.repository.save(entity);
  }

  /**
   * Gán lại token cho user khác (đăng xuất rồi đăng nhập tài khoản khác trên cùng thiết bị).
   * Cập nhật luôn deviceName/platform vì cùng token nhưng client có thể đổi tên thiết bị.
   */
  async reassignToUser(
    id: string,
    userId: number,
    deviceName: string | null,
    platform: DevicePlatform,
  ): Promise<void> {
    await this.repository.update(id, {
      userId,
      deviceName,
      platform,
      lastUsedAt: new Date(),
    });
  }

  async touchLastUsedAt(
    id: string,
    deviceName: string | null,
    platform: DevicePlatform,
  ): Promise<void> {
    await this.repository.update(id, {
      deviceName,
      platform,
      lastUsedAt: new Date(),
    });
  }

  /** Đánh dấu các token vừa nhận push thành công - dùng để biết thiết bị nào còn sống. */
  async touchManyByTokens(fcmTokens: string[]): Promise<void> {
    if (fcmTokens.length === 0) {
      return;
    }
    await this.repository.update(
      { fcmToken: In(fcmTokens) },
      { lastUsedAt: new Date() },
    );
  }

  async deleteByUserAndToken(
    userId: number,
    fcmToken: string,
  ): Promise<boolean> {
    const result = await this.repository.delete({ userId, fcmToken });
    return (result.affected ?? 0) > 0;
  }

  /** Dọn token FCM đã vô hiệu (app bị gỡ, token hết hạn) - xem FcmService. */
  async deleteByTokens(fcmTokens: string[]): Promise<number> {
    if (fcmTokens.length === 0) {
      return 0;
    }
    const result = await this.repository.delete({ fcmToken: In(fcmTokens) });
    return result.affected ?? 0;
  }
}
