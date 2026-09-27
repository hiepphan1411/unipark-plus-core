import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository } from 'typeorm';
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

  saveMany(shifts: GuardShift[]): Promise<GuardShift[]> {
    return this.repository.save(shifts);
  }

  async remove(shift: GuardShift): Promise<void> {
    await this.repository.remove(shift);
  }
}
