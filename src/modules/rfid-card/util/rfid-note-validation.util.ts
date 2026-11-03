import { BadRequestException } from '@nestjs/common';
import { maxLength } from 'class-validator';

/** Match the removed DTO MaxLength validator, including Unicode surrogate pairs. */
export function assertRfidNoteLength(
  note: string | null | undefined,
  limit: number,
): void {
  if (note != null && !maxLength(note, limit)) {
    throw new BadRequestException(
      `Ghi chú/lý do cấp RFID không được dài quá ${limit} ký tự.`,
    );
  }
}
