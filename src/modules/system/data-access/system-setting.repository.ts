import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SystemSetting } from './system-setting.entity';

@Injectable()
export class SystemSettingRepository {
  constructor(
    @InjectRepository(SystemSetting)
    private readonly repository: Repository<SystemSetting>,
  ) {}

  findAll(): Promise<SystemSetting[]> {
    return this.repository.find();
  }

  async upsertMany(
    rows: { key: string; value: number }[],
    updatedBy: number,
  ): Promise<void> {
    await this.repository.upsert(
      rows.map((row) => ({ ...row, updatedBy })),
      ['key'],
    );
  }
}
