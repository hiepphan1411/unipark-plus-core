import { QueryFailedError } from 'typeorm';

// Mã lỗi Postgres khi vi phạm unique index
const UNIQUE_VIOLATION = '23505';

export function isUniqueViolation(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driverError = (
    error as QueryFailedError & { driverError?: { code?: string } }
  ).driverError;
  return driverError?.code === UNIQUE_VIOLATION;
}

/** UID gõ tay hay lẫn khoảng trắng/chữ thường - cùng cách chuẩn hoá với AdminRfidService */
export function normalizeCardUid(cardUid: string): string {
  return cardUid.replace(/\s+/g, '').toUpperCase();
}
