import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { GuestVisit } from './guest-visit.entity';

@Injectable()
export class GuestRepository {
  constructor(
    @InjectRepository(GuestVisit)
    private readonly repository: Repository<GuestVisit>,
  ) {}

  findById(id: string): Promise<GuestVisit | null> {
    return this.repository.findOne({ where: { id } });
  }

  save(guestVisit: GuestVisit): Promise<GuestVisit> {
    return this.repository.save(guestVisit);
  }
}
