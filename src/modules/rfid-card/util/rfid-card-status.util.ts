import { RfidCard } from '../../vehicle-checkin/data-access/rfid-card.entity';
import { RfidCardBatch } from '../data-access/rfid-card-batch.entity';
import { RfidCardBatchStatus, RfidCardStatus } from './rfid-card.constants';

type CardState = Pick<RfidCard, 'isActive' | 'lockedAt' | 'lostAt'>;

export function getRfidCardStatus(card: CardState): RfidCardStatus {
  if (card.isActive) {
    return card.lockedAt ? RfidCardStatus.LOCKED : RfidCardStatus.ACTIVE;
  }
  return card.lostAt ? RfidCardStatus.LOST : RfidCardStatus.REVOKED;
}

/** Thẻ còn thuộc chủ (đang dùng hoặc đang tự khoá) - chưa được đăng ký thẻ khác */
export function isUsableCard(card: CardState): boolean {
  return card.isActive;
}

/**
 * Trạng thái đợt tính theo thời điểm hiện tại, không lưu cột - tránh phải chạy cron đổi trạng thái.
 * `taken` = số yêu cầu đang giữ suất (không tính đã huỷ/từ chối).
 */
export function getBatchStatus(
  batch: Pick<
    RfidCardBatch,
    'registrationStartAt' | 'registrationEndAt' | 'closedAt' | 'capacity'
  >,
  taken: number,
  now: Date = new Date(),
): RfidCardBatchStatus {
  if (batch.closedAt || now >= batch.registrationEndAt) {
    return RfidCardBatchStatus.CLOSED;
  }
  if (now < batch.registrationStartAt) return RfidCardBatchStatus.UPCOMING;
  if (batch.capacity !== null && taken >= batch.capacity) {
    return RfidCardBatchStatus.FULL;
  }
  return RfidCardBatchStatus.OPEN;
}

export function remainingSlots(
  capacity: number | null,
  taken: number,
): number | null {
  return capacity === null ? null : Math.max(capacity - taken, 0);
}

/** Chỉ lộ 4 ký tự cuối của UID cho app - đủ để chủ thẻ nhận ra thẻ, không đủ để nhân bản */
export function lastFourOfUid(cardUid: string): string {
  return cardUid.slice(-4).toUpperCase();
}
