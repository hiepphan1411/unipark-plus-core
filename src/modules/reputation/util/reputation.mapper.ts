import { ReputationEvent } from '../data-access/reputation-event.entity';
import { ReputationComplaint } from '../data-access/reputation-complaint.entity';
import {
  AdminReputationEventResponseDto,
  ReputationEventResponseDto,
} from '../dto/reputation-event-response.dto';
import {
  ComplaintResponseDto,
  StaffComplaintResponseDto,
} from '../dto/complaint-response.dto';
import {
  NGUONG_NHAN_UY_TIN,
  NHAN_SU_KIEN,
  ReputationStatusLabel,
} from './reputation.constants';

export function toReputationStatusLabel(
  points: number,
  levels: readonly {
    min: number;
    label: ReputationStatusLabel;
  }[] = NGUONG_NHAN_UY_TIN,
): ReputationStatusLabel {
  return levels.find((level) => points >= level.min)!.label;
}

export function toReputationEventResponseDto(
  event: ReputationEvent,
): ReputationEventResponseDto {
  return {
    id: event.id,
    loaiSuKien: event.eventType,
    nhanSuKien: NHAN_SU_KIEN[event.eventType],
    diemAnhHuong: event.impactPoints,
    diemTruocKhi: event.pointsBefore,
    diemSauKhi: event.pointsAfter,
    anhMinhChung: event.evidenceUrl ?? null,
    ghiChu: event.note ?? null,
    thoiGian: event.occurredAt,
  };
}

export function toAdminReputationEventResponseDto(
  event: ReputationEvent,
): AdminReputationEventResponseDto {
  return {
    ...toReputationEventResponseDto(event),
    userId: event.userId,
    cameraId: event.cameraId ?? null,
    nguoiXuLy: event.handledBy ?? null,
    khieuNaiId: event.complaintId ?? null,
  };
}

export function toComplaintResponseDto(
  complaint: ReputationComplaint,
): ComplaintResponseDto {
  return {
    id: complaint.id,
    suKienGocId: complaint.originEventId,
    lyDoKhieuNai: complaint.reason,
    anhDinhKem: complaint.attachmentUrl ?? null,
    trangThai: complaint.status,
    ketQua: complaint.result ?? null,
    thoiGianGui: complaint.submittedAt,
    thoiGianXuLy: complaint.handledAt ?? null,
    suKienGoc: complaint.originEvent
      ? toReputationEventResponseDto(complaint.originEvent)
      : null,
  };
}

export function toStaffComplaintResponseDto(
  complaint: ReputationComplaint,
): StaffComplaintResponseDto {
  return {
    ...toComplaintResponseDto(complaint),
    nguon: complaint.source,
    userId: complaint.userId,
    hoTenNguoiDung: complaint.user?.fullName ?? null,
    nguoiXuLy: complaint.handledBy ?? null,
    suKienGoc: complaint.originEvent
      ? toAdminReputationEventResponseDto(complaint.originEvent)
      : null,
  };
}
