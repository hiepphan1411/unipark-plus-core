import { RfidCard } from '../../vehicle-checkin/data-access/rfid-card.entity';
import { RfidCardBatch } from '../data-access/rfid-card-batch.entity';
import { RfidCardRequest } from '../data-access/rfid-card-request.entity';
import {
  BatchStatusCounts,
  takenFromCounts,
} from '../data-access/rfid-card-batch.repository';
import {
  MyRfidCardDto,
  MyRfidCardRequestDto,
  RfidCardBatchSummaryDto,
} from '../dto/my-rfid-card.dto';
import {
  AdminRfidCardBatchDto,
  AdminRfidCardRequestDto,
} from '../dto/rfid-card-issuance.dto';
import { RfidCardRequestStatus } from './rfid-card.constants';
import {
  getBatchStatus,
  getRfidCardStatus,
  lastFourOfUid,
  remainingSlots,
} from './rfid-card-status.util';

export function toMyRfidCardDto(card: RfidCard): MyRfidCardDto {
  return {
    id: card.id,
    last4: lastFourOfUid(card.cardUid),
    status: getRfidCardStatus(card),
    issuedAt: card.issuedAt ?? card.createdAt,
    lockedAt: card.lockedAt,
    lostAt: card.lostAt,
  };
}

export function toBatchSummaryDto(
  batch: RfidCardBatch,
  taken: number,
  now: Date = new Date(),
): RfidCardBatchSummaryDto {
  return {
    id: batch.id,
    name: batch.name,
    description: batch.description,
    registrationStartAt: batch.registrationStartAt,
    registrationEndAt: batch.registrationEndAt,
    pickupInfo: batch.pickupInfo,
    capacity: batch.capacity,
    remaining: remainingSlots(batch.capacity, taken),
    status: getBatchStatus(batch, taken, now),
  };
}

export function toMyRequestDto(request: RfidCardRequest): MyRfidCardRequestDto {
  return {
    id: request.id,
    type: request.type,
    status: request.status,
    batch: {
      id: request.batchId,
      name: request.batch?.name ?? '',
      pickupInfo: request.batch?.pickupInfo ?? null,
    },
    note: request.note,
    rejectReason: request.rejectReason,
    cardLast4: request.cardUid ? lastFourOfUid(request.cardUid) : null,
    createdAt: request.createdAt,
    approvedAt: request.approvedAt,
    issuedAt: request.issuedAt,
    rejectedAt: request.rejectedAt,
    cancelledAt: request.cancelledAt,
  };
}

export function toAdminBatchDto(
  batch: RfidCardBatch,
  counts: BatchStatusCounts,
  now: Date = new Date(),
): AdminRfidCardBatchDto {
  const taken = takenFromCounts(counts);
  return {
    ...toBatchSummaryDto(batch, taken, now),
    closedAt: batch.closedAt,
    counts: {
      pending: counts[RfidCardRequestStatus.PENDING],
      approved: counts[RfidCardRequestStatus.APPROVED],
      issued: counts[RfidCardRequestStatus.ISSUED],
      rejected: counts[RfidCardRequestStatus.REJECTED],
      cancelled: counts[RfidCardRequestStatus.CANCELLED],
    },
    createdAt: batch.createdAt,
  };
}

export function toAdminRequestDto(
  request: RfidCardRequest,
): AdminRfidCardRequestDto {
  const user = request.user;
  return {
    id: request.id,
    type: request.type,
    status: request.status,
    user: user
      ? {
          id: user.id,
          fullName: user.fullName,
          email: user.email,
          phoneNumber: user.phoneNumber,
          userIdNumber: user.userIdNumber,
          role: user.role,
        }
      : null,
    batchId: request.batchId,
    batchName: request.batch?.name ?? null,
    note: request.note,
    rejectReason: request.rejectReason,
    cardUid: request.cardUid,
    replacedCardUid: request.replacedCardUid,
    processedByName: request.processor
      ? (request.processor.fullName ?? request.processor.email)
      : null,
    createdAt: request.createdAt,
    approvedAt: request.approvedAt,
    issuedAt: request.issuedAt,
    rejectedAt: request.rejectedAt,
    cancelledAt: request.cancelledAt,
  };
}
