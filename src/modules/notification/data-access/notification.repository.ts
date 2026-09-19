import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { Notification } from './notification.entity';

@Injectable()
export class NotificationRepository {
  constructor(
    @InjectRepository(Notification)
    private readonly repository: Repository<Notification>,
  ) {}

  create(data: Partial<Notification>): Promise<Notification> {
    const entity = this.repository.create(data);
    return this.repository.save(entity);
  }

  findPageByUserId(
    userId: number,
    page: number,
    limit: number,
  ): Promise<[Notification[], number]> {
    return this.repository.findAndCount({
      where: { userId },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  countUnread(userId: number): Promise<number> {
    return this.repository.count({ where: { userId, isRead: false } });
  }

  findByIdAndUserId(id: string, userId: number): Promise<Notification | null> {
    return this.repository.findOne({ where: { id, userId } });
  }

  /**
   * Trả về false khi thông báo không tồn tại hoặc không thuộc user - service dịch thành 404.
   * Điều kiện luôn kèm userId để user A không đánh dấu đọc được thông báo của user B.
   */
  async markAsRead(id: string, userId: number): Promise<boolean> {
    const result = await this.repository.update(
      { id, userId },
      { isRead: true },
    );
    return (result.affected ?? 0) > 0;
  }

  async markAllAsRead(userId: number): Promise<number> {
    const result = await this.repository.update(
      { userId, isRead: false },
      { isRead: true },
    );
    return result.affected ?? 0;
  }

  async deleteCreatedBefore(threshold: Date): Promise<number> {
    const result = await this.repository.delete({
      createdAt: LessThan(threshold),
    });
    return result.affected ?? 0;
  }
}
