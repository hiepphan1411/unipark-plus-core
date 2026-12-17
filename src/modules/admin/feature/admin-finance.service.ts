import { Injectable, NotFoundException } from '@nestjs/common';
import {
  AdminFinanceRepository,
  type SessionRow,
  type TxRow,
} from '../data-access/admin-finance.repository';
import {
  AdminSessionDetailDto,
  AdminSessionDto,
  AdminTransactionDetailDto,
  AdminTransactionDto,
  ListSessionsQueryDto,
  ListTransactionsQueryDto,
  TransactionSummaryDto,
} from '../dto/admin-finance.dto';
import type { Paginated } from '../dto/admin-common.dto';
import { AdminErrorMessage } from '../util/admin.constants';
import { samePlate } from '../../vehicle-checkin/util/plate-normalizer.util';
import { CheckinStatus } from '../../vehicle-checkin/util/vehicle-checkin.constants';
import {
  TransactionStatus,
  TransactionType,
} from '../../payment/util/payment.constants';
import { toGateAuditLogDto } from '../../vehicle-checkin/util/gate-audit.mapper';

function toTransaction(row: TxRow): AdminTransactionDto {
  return {
    id: row.id,
    amount: row.amount,
    type: row.type as TransactionType,
    status: row.status as TransactionStatus,
    method: row.method ?? null,
    referenceCode: row.referenceCode,
    sepayTransactionId: row.sepayTransactionId,
    createdAt: row.createdAt,
    user: row.userId
      ? {
          id: row.userId,
          fullName: row.userFullName,
          email: row.userEmail ?? '',
        }
      : null,
  };
}

function toSession(row: SessionRow): AdminSessionDto {
  const durationMinutes = row.exitTime
    ? Math.max(
        0,
        Math.round(
          (new Date(row.exitTime).getTime() -
            new Date(row.entryTime).getTime()) /
            60000,
        ),
      )
    : null;
  return {
    id: row.id,
    entryPlate: row.entryPlate,
    exitPlate: row.exitPlate,
    entryTime: row.entryTime,
    exitTime: row.exitTime,
    status: row.status as CheckinStatus,
    feeCharged: row.feeCharged,
    cardUid: row.cardUid,
    durationMinutes,
    // Biển số lúc ra khác lúc vào là dấu hiệu cần bảo vệ xem lại ảnh
    plateMismatch: !!row.exitPlate && !samePlate(row.exitPlate, row.entryPlate),
    hasImages: row.hasImages,
    user: row.userId
      ? {
          id: row.userId,
          fullName: row.userFullName,
          email: row.userEmail ?? '',
        }
      : null,
  };
}

// Ảnh AI trả về có thể là URL, data URI hoặc base64 trần - quy về dạng <img src> dùng được
function toImageSrc(value: string | null): string | null {
  if (!value) return null;
  if (/^(https?:|data:|\/)/.test(value)) return value;
  return `data:image/jpeg;base64,${value}`;
}

@Injectable()
export class AdminFinanceService {
  constructor(private readonly repository: AdminFinanceRepository) {}

  async listTransactions(
    query: ListTransactionsQueryDto,
  ): Promise<
    Paginated<AdminTransactionDto> & { summary: TransactionSummaryDto }
  > {
    const [[rows, total], summary] = await Promise.all([
      this.repository.findTransactions(query),
      this.repository.transactionSummary(query),
    ]);
    return {
      items: rows.map(toTransaction),
      total,
      page: query.page,
      limit: query.limit,
      summary,
    };
  }

  async transactionDetail(id: number): Promise<AdminTransactionDetailDto> {
    const row = await this.repository.findTransaction(id);
    if (!row)
      throw new NotFoundException(AdminErrorMessage.TRANSACTION_NOT_FOUND);
    return {
      ...toTransaction(row),
      walletId: row.walletId,
      walletBalance: row.walletBalance,
      sepayRawPayload: row.sepayRawPayload,
    };
  }

  async listSessions(
    query: ListSessionsQueryDto,
  ): Promise<Paginated<AdminSessionDto>> {
    const [rows, total] = await this.repository.findSessions(query);
    return {
      items: rows.map(toSession),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async sessionDetail(id: string): Promise<AdminSessionDetailDto> {
    const row = await this.repository.findSession(id);
    if (!row) throw new NotFoundException(AdminErrorMessage.SESSION_NOT_FOUND);
    const overrides = await this.repository.findGateAuditBySession(id);
    return {
      ...toSession(row),
      entryImage: toImageSrc(row.entryImage),
      exitImage: toImageSrc(row.exitImage),
      packageName: row.packageName,
      vehiclePlate: row.vehiclePlate,
      entryConfirmedAt: row.entryConfirmedAt,
      gateOverrides: overrides.map(toGateAuditLogDto),
    };
  }
}
