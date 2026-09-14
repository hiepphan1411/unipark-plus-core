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

  async getIncidents(): Promise<IncidentEntity[]> {
    const count = await this.incidentRepo.count();
    if (count === 0) {
      return [
        { id: 1, level: 'severe', type: 'wrong_plate', description: 'Sai biển số so với thẻ', plate: '59F1-99999', slot: 'A-12', status: 'pending', createdAt: new Date(), updatedAt: new Date() },
        { id: 2, level: 'medium', type: 'wrong_slot', description: 'Đỗ sai vị trí đăng ký', plate: '51H-11111', slot: 'B-05', status: 'pending', createdAt: new Date(), updatedAt: new Date() },
        { id: 3, level: 'light', type: 'tailgating', description: 'Nghi ngờ bám đuôi', plate: '59C1-22222', slot: 'C-18', status: 'pending', createdAt: new Date(), updatedAt: new Date() },
      ];
    }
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

  async manualOverride(data: any): Promise<IncidentEntity> {
    const incident = this.incidentRepo.create({
      level: 'medium',
      type: 'manual_override',
      description: data.reason || 'Bảo vệ can thiệp mở cổng',
      plate: data.plate,
      slot: data.gate,
      status: 'resolved'
    });
    return this.incidentRepo.save(incident);
  }
}
