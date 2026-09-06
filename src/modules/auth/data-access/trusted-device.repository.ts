import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TrustedDevice } from './trusted-device.entity';

@Injectable()
export class TrustedDeviceRepository {
  constructor(
    @InjectRepository(TrustedDevice)
    private readonly repository: Repository<TrustedDevice>,
  ) {}

  findByUserAndFingerprint(
    userId: number,
    deviceFingerprint: string,
  ): Promise<TrustedDevice | null> {
    return this.repository.findOne({ where: { userId, deviceFingerprint } });
  }

  findAllByUserId(userId: number): Promise<TrustedDevice[]> {
    return this.repository.find({
      where: { userId },
      order: { lastUsedAt: 'DESC' },
    });
  }

  create(data: Partial<TrustedDevice>): Promise<TrustedDevice> {
    const entity = this.repository.create(data);
    return this.repository.save(entity);
  }

  async touchLastUsedAt(id: number): Promise<void> {
    await this.repository.update(id, { lastUsedAt: new Date() });
  }

  async deleteForUser(id: number, userId: number): Promise<boolean> {
    const result = await this.repository.delete({ id, userId });
    return (result.affected ?? 0) > 0;
  }
}
