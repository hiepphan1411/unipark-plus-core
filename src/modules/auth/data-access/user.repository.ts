import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { ADMIN_POLICY } from '../../admin/util/admin-parameters.policy';
import { User } from './user.entity';
import { UserRole } from '../util/auth.constants';

@Injectable()
export class UserRepository {
  constructor(
    @InjectRepository(User)
    private readonly repository: Repository<User>,
    private readonly parameters: SystemParametersService,
  ) {}

  findByEmail(email: string): Promise<User | null> {
    return this.repository.findOne({ where: { email } });
  }

  /**
   * Tìm theo email không phân biệt hoa thường - người dùng gõ email trên điện thoại rất hay
   * bị viết hoa chữ đầu, không nên vì thế mà báo "không tìm thấy tài khoản".
   */
  findByEmailInsensitive(email: string): Promise<User | null> {
    return this.repository
      .createQueryBuilder('user')
      .where('LOWER(user.email) = LOWER(:email)', { email: email.trim() })
      .getOne();
  }

  findById(id: number): Promise<User | null> {
    return this.repository.findOne({ where: { id } });
  }

  /**
   * Tìm tương đối theo họ tên/email/SĐT trên 1 từ khoá duy nhất - dùng cho màn bảo vệ gán
   * thẻ RFID thủ công. Chỉ trả tài khoản còn hiệu lực (is_delete=false).
   */
  async searchActiveAccounts(term: string, limit?: number): Promise<User[]> {
    const resolvedLimit =
      limit ??
      (await this.parameters.readPolicy(ADMIN_POLICY)).userAccountSearchLimit;
    return this.repository
      .createQueryBuilder('user')
      .where('user.isDelete = false')
      .andWhere(
        '(user.fullName ILIKE :term OR user.email ILIKE :term OR user.phoneNumber ILIKE :term)',
        { term: `%${term}%` },
      )
      .take(resolvedLimit)
      .getMany();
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

  findAll(): Promise<User[]> {
    return this.repository.find({ order: { id: 'DESC' } });
  }
}
