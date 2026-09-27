import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, MoreThan, Repository } from 'typeorm';
import { UserPackage } from './user-package.entity';

@Injectable()
export class UserPackageRepository {
  constructor(
    @InjectRepository(UserPackage)
    private readonly repository: Repository<UserPackage>,
  ) {}

  /** Còn hiệu lực = có ít nhất 1 bản ghi mà expiresAt còn ở tương lai. */
  async existsActiveByUserId(userId: number): Promise<boolean> {
    const count = await this.repository.count({
      where: { userId, expiresAt: MoreThan(new Date()) },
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
}
