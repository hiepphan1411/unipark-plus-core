import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  EntityManager,
  In,
  IsNull,
  MoreThan,
  Repository,
} from 'typeorm';
import { ParkingSession } from '../../vehicle-checkin/data-access/parking-session.entity';
import { UserPackage } from './user-package.entity';

@Injectable()
export class UserPackageRepository {
  constructor(
    @InjectRepository(UserPackage)
    private readonly repository: Repository<UserPackage>,
  ) {}

  /** Còn hiệu lực = có ít nhất 1 bản ghi chưa hoàn, chưa hủy mà expiresAt còn ở tương lai. */
  async existsActiveByUserId(userId: number): Promise<boolean> {
    const count = await this.repository.count({
      where: {
        userId,
        expiresAt: MoreThan(new Date()),
        refundedAt: IsNull(),
        cancelledAt: IsNull(),
      },
    });
    return count > 0;
  }

  /** Các gói còn hạn, chưa hoàn và chưa hủy, hạn xa nhất đứng đầu - kèm servicePackage để lấy tên gói. */
  findActiveByUserId(userId: number): Promise<UserPackage[]> {
    return this.repository.find({
      where: {
        userId,
        expiresAt: MoreThan(new Date()),
        refundedAt: IsNull(),
        cancelledAt: IsNull(),
      },
      relations: { servicePackage: true },
      order: { expiresAt: 'DESC' },
    });
  }

  findById(id: number): Promise<UserPackage | null> {
    return this.repository.findOne({
      where: { id },
      relations: { servicePackage: true },
    });
  }

  /** Lần mua mới nhất, kể cả đã hoàn; dùng để xét điều kiện hoàn tiền. */
  findLatestByUserId(
    userId: number,
    manager?: EntityManager,
  ): Promise<UserPackage | null> {
    return (manager?.getRepository(UserPackage) ?? this.repository).findOne({
      where: { userId },
      order: { purchasedAt: 'DESC' },
    });
  }

  // Khóa riêng user_packages, tránh khóa phía nullable của JOIN với servicePackage.
  lockById(
    manager: EntityManager,
    id: number,
    userId: number,
  ): Promise<UserPackage | null> {
    return manager.findOne(UserPackage, {
      where: { id, userId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  saveWithManager(
    manager: EntityManager,
    userPackage: UserPackage,
  ): Promise<UserPackage> {
    return manager.save(UserPackage, userPackage);
  }

  /** Lịch sử mua gói của 1 user, mới nhất trước - dùng cho trang test luồng của dev. */
  findRecentByUserId(userId: number, limit = 20): Promise<UserPackage[]> {
    return this.repository.find({
      where: { userId },
      relations: { servicePackage: true },
      order: { expiresAt: 'DESC' },
      take: limit,
    });
  }

  /**
   * Gói chưa hoàn, chưa hủy có hạn xa nhất của user (kể cả đã hết) - gọi trong transaction mua
   * gói để tính mốc nối tiếp. Gói đã hoàn/hủy bị bỏ qua: mua lại sau đó thì bắt đầu ngay, không
   * nối sau hạn cũ đã hoàn tiền. Transaction đó đã khoá dòng ví của user nên 2 lần mua đồng thời
   * không đọc trùng.
   */
  findLatestWithManager(
    manager: EntityManager,
    userId: number,
  ): Promise<UserPackage | null> {
    return manager.findOne(UserPackage, {
      where: { userId, refundedAt: IsNull(), cancelledAt: IsNull() },
      order: { expiresAt: 'DESC' },
    });
  }

  /**
   * Các gói đang hiệu lực hoặc đã mua nối tiếp (chưa tới ngày bắt đầu) và chưa hủy - đúng tập
   * sẽ bị hủy khi người dùng hủy gói. Gọi trong transaction đã khoá dòng ví nên không chạy song
   * song với mua gói/tự gia hạn của cùng user. Sắp theo ngày bắt đầu để hiện đúng thứ tự.
   */
  findCancellableWithManager(
    manager: EntityManager,
    userId: number,
    now: Date,
  ): Promise<UserPackage[]> {
    return manager.find(UserPackage, {
      where: {
        userId,
        expiresAt: MoreThan(now),
        refundedAt: IsNull(),
        cancelledAt: IsNull(),
      },
      relations: { servicePackage: true },
      order: { expiresAt: 'ASC' },
    });
  }

  saveAllWithManager(
    manager: EntityManager,
    records: UserPackage[],
  ): Promise<UserPackage[]> {
    return manager.save(UserPackage, records);
  }

  /**
   * Số lượt gửi xe của user vào bãi trong [since, until] - để biết gói đã được dùng hay chưa
   * khi tính hoàn tiền (điều kiện hoàn 100% là chưa có lượt nào).
   */
  countSessionsBetween(
    manager: EntityManager,
    userId: number,
    since: Date,
    until: Date,
  ): Promise<number> {
    return manager.count(ParkingSession, {
      where: {
        userId,
        entryTime: Between(since, until),
      },
    });
  }

  /** User đang có xe trong bãi (đã vào, chưa ra) - hủy gói xong lượt này sẽ bị tính phí. */
  async hasVehicleInLot(
    manager: EntityManager,
    userId: number,
  ): Promise<boolean> {
    const count = await manager.count(ParkingSession, {
      where: { userId, exitTime: IsNull() },
    });
    return count > 0;
  }

  createWithManager(
    manager: EntityManager,
    data: Partial<UserPackage>,
  ): Promise<UserPackage> {
    const entity = manager.create(UserPackage, data);
    return manager.save(UserPackage, entity);
  }

  /** Bật/tắt tự gia hạn cho mọi gói còn hạn của user; trả số bản ghi đã đổi. */
  async setAutoRenewForActive(
    userId: number,
    autoRenew: boolean,
  ): Promise<number> {
    const result = await this.repository.update(
      {
        userId,
        expiresAt: MoreThan(new Date()),
        refundedAt: IsNull(),
        cancelledAt: IsNull(),
      },
      { autoRenew },
    );
    return result.affected ?? 0;
  }

  /**
   * Gói vừa hết hạn trong khoảng [since, until], còn bật tự gia hạn và cron chưa xử lý.
   * Giới hạn `since` để không gia hạn hàng loạt gói người dùng đã bỏ từ lâu.
   */
  findAutoRenewCandidates(since: Date, until: Date): Promise<UserPackage[]> {
    return this.repository.find({
      where: {
        autoRenew: true,
        autoRenewHandledAt: IsNull(),
        refundedAt: IsNull(),
        cancelledAt: IsNull(),
        expiresAt: Between(since, until),
      },
      order: { expiresAt: 'DESC' },
    });
  }

  async markAutoRenewHandled(ids: number[], at: Date): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.repository.update({ id: In(ids) }, { autoRenewHandledAt: at });
  }
}
