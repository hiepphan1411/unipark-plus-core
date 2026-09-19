import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../auth/data-access/user.entity';
import { UserRole, UserStatus } from '../../auth/util/auth.constants';

/**
 * Chỉ đọc bảng users để biết cần gửi thông báo broadcast cho những ai.
 * Tách riêng khỏi UserRepository của AuthModule để NotificationModule không phải import
 * AuthModule - AuthModule đã import NotificationModule (hook logout) nên sẽ thành phụ thuộc vòng.
 */
@Injectable()
export class NotificationRecipientRepository {
  constructor(
    @InjectRepository(User)
    private readonly repository: Repository<User>,
  ) {}

  /** Tài khoản đã xóa mềm hoặc đang bị khóa không nhận thông báo broadcast. */
  private async findIds(where: Record<string, unknown>): Promise<number[]> {
    const rows = await this.repository.find({
      select: { id: true },
      where: { ...where, isDelete: false, status: UserStatus.ACTIVE },
      order: { id: 'ASC' },
    });
    return rows.map((row) => row.id);
  }

  findIdsByRole(role: UserRole): Promise<number[]> {
    return this.findIds({ role });
  }

  findAllIds(): Promise<number[]> {
    return this.findIds({});
  }
}
