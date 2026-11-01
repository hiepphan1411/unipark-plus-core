import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, Repository } from 'typeorm';
import { GuardShift } from './guard-shift.entity';

@Injectable()
export class GuardShiftRepository {
  constructor(
    @InjectRepository(GuardShift)
    private readonly repository: Repository<GuardShift>,
  ) {}

  findInRange(
    from: string,
    to: string,
    guardId?: number,
  ): Promise<GuardShift[]> {
    return this.repository.find({
      where: { shiftDate: Between(from, to), ...(guardId ? { guardId } : {}) },
      relations: { guard: true },
      order: { shiftDate: 'ASC', startTime: 'ASC' },
    });
  }

  findById(id: string): Promise<GuardShift | null> {
    return this.repository.findOne({
      where: { id },
      relations: { guard: true },
    });
  }

  findByIds(ids: string[]): Promise<GuardShift[]> {
    return this.repository.find({
      where: { id: In(ids) },
      relations: { guard: true },
      order: { shiftDate: 'ASC', startTime: 'ASC' },
    });
  }

  saveMany(shifts: GuardShift[]): Promise<GuardShift[]> {
    return this.repository.save(shifts);
  }

  async remove(shift: GuardShift): Promise<void> {
    await this.repository.remove(shift);
  }

  // Một lần lưu kéo thả là một thay đổi: lỗi giữa chừng không được để lịch nửa cũ nửa mới
  async moveShifts(
    moves: { id: string; guardId: number; date: string }[],
  ): Promise<void> {
    await this.repository.manager.transaction(async (manager) => {
      for (const move of moves)
        await manager.update(GuardShift, move.id, {
          guardId: move.guardId,
          shiftDate: move.date,
        });
    });
  }

  // Xóa ca cũ và thêm ca mới cùng một giao dịch: lỗi giữa chừng không được để kỳ đó mất lịch
  async replaceShifts(
    removed: GuardShift[],
    added: GuardShift[],
  ): Promise<void> {
    await this.repository.manager.transaction(async (manager) => {
      if (removed.length > 0) await manager.remove(GuardShift, removed);
      await manager.save(GuardShift, added);
    });
  }
}
