import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { IncidentEntity } from '../../data-access/incident.entity';

@Injectable()
export class IncidentService {
  constructor(
    @InjectRepository(IncidentEntity)
    private readonly incidentRepo: Repository<IncidentEntity>,
  ) {}

  // Bảng rỗng thì trả rỗng - không bao giờ trả dữ liệu mẫu ra API thật
  getIncidents(): Promise<IncidentEntity[]> {
    return this.incidentRepo.find({ order: { createdAt: 'DESC' } });
  }

  async resolveIncident(id: number): Promise<IncidentEntity> {
    const incident = await this.incidentRepo.findOne({ where: { id } });
    if (!incident) {
      throw new NotFoundException('Incident not found');
    }
    incident.status = 'resolved';
    return this.incidentRepo.save(incident);
  }
}
