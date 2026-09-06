import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './user.entity';
import { UserRole } from '../util/auth.constants';

@Injectable()
export class UserRepository {
  constructor(
    @InjectRepository(User)
    private readonly repository: Repository<User>,
  ) {}

  findByEmail(email: string): Promise<User | null> {
    return this.repository.findOne({ where: { email } });
  }

  findById(id: number): Promise<User | null> {
    return this.repository.findOne({ where: { id } });
  }

  save(user: User): Promise<User> {
    return this.repository.save(user);
  }

  async bumpTokenVersion(userId: number): Promise<number | null> {
    const result = await this.repository
      .createQueryBuilder()
      .update(User)
      .set({ tokenVersion: () => 'token_version + 1' })
      .where('id = :id', { id: userId })
      .returning(['token_version', 'tokenVersion'])
      .execute();

    const rows = result.raw as {
      token_version?: number;
      tokenVersion?: number;
    }[];
    return rows.length > 0
      ? (rows[0].token_version ?? rows[0].tokenVersion ?? null)
      : null;
  }

  async updateRoleAndBumpVersion(
    userId: number,
    role: UserRole,
  ): Promise<User | null> {
    return this.repository.manager.transaction(async (manager) => {
      const user = await manager.findOne(User, { where: { id: userId } });
      if (!user) {
        return null;
      }
      user.role = role;
      user.tokenVersion += 1;
      return manager.save(user);
    });
  }
}
