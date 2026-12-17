import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { GateAuditLog } from './gate-audit-log.entity';
import { GATE_AUDIT_CHAIN_LOCK_KEY } from '../util/gate-audit.constants';
import {
  GATE_AUDIT_GENESIS_HASH,
  GateAuditChainVerification,
  computeGateAuditHash,
  verifyGateAuditChain,
} from '../util/gate-audit-chain.util';

export type NewGateAuditLog = Pick<
  GateAuditLog,
  | 'action'
  | 'direction'
  | 'sessionId'
  | 'plate'
  | 'cardUid'
  | 'ownerUserId'
  | 'operatorUserId'
  | 'operatorName'
  | 'operatorRole'
  | 'reason'
  | 'identityProof'
  | 'note'
  | 'ipAddress'
>;

export interface GateAuditFilter {
  action?: string;
  operatorUserId?: number;
  plate?: string;
  from?: Date;
  to?: Date;
  limit: number;
}

// APPEND-ONLY: chủ đích không có update()/delete()
@Injectable()
export class GateAuditLogRepository {
  constructor(
    @InjectRepository(GateAuditLog)
    private readonly repository: Repository<GateAuditLog>,
    private readonly dataSource: DataSource,
  ) {}

  /** Khoá advisory trong transaction: hai lượt ghi đồng thời không lấy trùng đầu chuỗi. */
  append(data: NewGateAuditLog): Promise<GateAuditLog> {
    return this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock($1)', [
        GATE_AUDIT_CHAIN_LOCK_KEY,
      ]);
      const head = await manager
        .createQueryBuilder(GateAuditLog, 'log')
        .select(['log.chainSeq', 'log.rowHash'])
        .orderBy('log.chainSeq', 'DESC')
        .limit(1)
        .getOne();
      const chainSeq = head ? Number(head.chainSeq) + 1 : 1;
      const prevHash = head?.rowHash ?? GATE_AUDIT_GENESIS_HASH;
      // Giờ do máy chủ đặt (không lấy DEFAULT now() của DB) để băm lúc ghi trùng với lúc đọc lại
      const occurredAt = new Date();
      const rowHash = computeGateAuditHash({
        ...data,
        chainSeq,
        prevHash,
        occurredAt,
      });
      const row = {
        ...data,
        occurredAt,
        chainSeq: String(chainSeq),
        prevHash,
        rowHash,
      };
      const result = await manager.insert(GateAuditLog, row);
      return Object.assign(
        manager.create(GateAuditLog, row),
        result.generatedMaps[0] as Partial<GateAuditLog>,
      );
    });
  }

  list(filter: GateAuditFilter): Promise<GateAuditLog[]> {
    const query = this.repository
      .createQueryBuilder('log')
      .orderBy('log.chainSeq', 'DESC')
      .limit(filter.limit);
    if (filter.action) {
      query.andWhere('log.action = :action', { action: filter.action });
    }
    if (filter.operatorUserId) {
      query.andWhere('log.operatorUserId = :operatorUserId', {
        operatorUserId: filter.operatorUserId,
      });
    }
    if (filter.plate) {
      query.andWhere(
        "UPPER(REGEXP_REPLACE(log.plate, '[^A-Za-z0-9]', '', 'g')) LIKE :plate",
        { plate: `%${filter.plate}%` },
      );
    }
    if (filter.from) {
      query.andWhere('log.occurredAt >= :from', { from: filter.from });
    }
    if (filter.to) {
      query.andWhere('log.occurredAt <= :to', { to: filter.to });
    }
    return query.getMany();
  }

  findBySessionIds(sessionIds: readonly string[]): Promise<GateAuditLog[]> {
    if (sessionIds.length === 0) {
      return Promise.resolve([]);
    }
    return this.repository.find({
      where: { sessionId: In([...sessionIds]) },
      order: { chainSeq: 'ASC' },
    });
  }

  async verifyChain(): Promise<GateAuditChainVerification> {
    const rows = await this.repository.find({ order: { chainSeq: 'ASC' } });
    return verifyGateAuditChain(
      rows.map((row) => ({ ...row, chainSeq: Number(row.chainSeq) })),
    );
  }
}
