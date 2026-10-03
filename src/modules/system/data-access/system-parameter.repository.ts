import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository } from 'typeorm';
import { SystemParameterEntity } from './system-parameter.entity';
import type { SystemParameterDataType } from '../dto/system-parameters.dto';

export interface SystemParameterFilter {
  q?: string;
  module?: string;
  dataType?: SystemParameterDataType;
  isVisible?: boolean;
  isConfigWeb?: boolean;
}

@Injectable()
export class SystemParameterRepository {
  constructor(
    @InjectRepository(SystemParameterEntity)
    private readonly repository: Repository<SystemParameterEntity>,
  ) {}

  findAll(filter: SystemParameterFilter): Promise<SystemParameterEntity[]> {
    const qb = this.repository
      .createQueryBuilder('parameter')
      .where('parameter.isDeleted = false');

    const keyword = filter.q?.trim();
    if (keyword) {
      qb.andWhere(
        new Brackets((where) =>
          where
            .where('parameter.tag ILIKE :keyword', {
              keyword: `%${keyword}%`,
            })
            .orWhere('parameter.module ILIKE :keyword')
            .orWhere('parameter.description ILIKE :keyword'),
        ),
      );
    }

    if (filter.module) {
      qb.andWhere('parameter.module = :module', { module: filter.module });
    }
    if (filter.dataType) {
      qb.andWhere('parameter.dataType = :dataType', {
        dataType: filter.dataType,
      });
    }
    if (filter.isVisible !== undefined) {
      qb.andWhere('parameter.isVisible = :isVisible', {
        isVisible: filter.isVisible,
      });
    }
    if (filter.isConfigWeb !== undefined) {
      qb.andWhere('parameter.isConfigWeb = :isConfigWeb', {
        isConfigWeb: filter.isConfigWeb,
      });
    }

    return qb
      .orderBy('parameter.sortOrder', 'ASC')
      .addOrderBy('parameter.module', 'ASC', 'NULLS LAST')
      .addOrderBy('parameter.tag', 'ASC')
      .getMany();
  }

  findById(id: number): Promise<SystemParameterEntity | null> {
    return this.repository.findOne({ where: { id, isDeleted: false } });
  }

  findByTag(tag: string): Promise<SystemParameterEntity | null> {
    return this.repository.findOne({ where: { tag, isDeleted: false } });
  }

  tagTaken(tag: string, exceptId?: number): Promise<boolean> {
    const qb = this.repository
      .createQueryBuilder('parameter')
      .where('parameter.tag = :tag', { tag })
      .andWhere('parameter.isDeleted = false');
    if (exceptId !== undefined) {
      qb.andWhere('parameter.id <> :exceptId', { exceptId });
    }
    return qb.getExists();
  }

  save(parameter: SystemParameterEntity): Promise<SystemParameterEntity> {
    return this.repository.save(parameter);
  }
}
