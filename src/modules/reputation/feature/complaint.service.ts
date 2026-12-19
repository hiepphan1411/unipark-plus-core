import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { ReputationComplaint } from '../data-access/reputation-complaint.entity';
import { ReputationEvent } from '../data-access/reputation-event.entity';
import { ReputationComplaintRepository } from '../data-access/reputation-complaint.repository';
import { ReputationEventRepository } from '../data-access/reputation-event.repository';
import { ReputationLookupRepository } from '../data-access/reputation-lookup.repository';
import { TaoKhieuNaiDto } from '../dto/tao-khieu-nai.dto';
import { XuLyKhieuNaiDto } from '../dto/xu-ly-khieu-nai.dto';
import {
  ComplaintListResponseDto,
  ComplaintResponseDto,
  StaffComplaintListResponseDto,
  StaffComplaintResponseDto,
} from '../dto/complaint-response.dto';
import {
  ListComplaintsQueryDto,
  PaginationQueryDto,
} from '../dto/reputation-query.dto';
import {
  COMPLAINT_WINDOW_DAYS,
  ComplaintAction,
  ComplaintSource,
  ComplaintStatus,
  REPUTATION_AUDIT_CONTEXT,
  ReputationErrorMessage,
  ReputationEventType,
  VIOLATION_EVENT_TYPES,
} from '../util/reputation.constants';
import {
  toComplaintResponseDto,
  toStaffComplaintResponseDto,
} from '../util/reputation.mapper';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { NotificationService } from '../../notification/feature/notification.service';
import { NotificationType } from '../../notification/util/notification.constants';
import { SystemService } from '../../system/feature/system/system.service';
import { ReputationGateway } from './reputation.gateway';
import { ReputationService } from './reputation.service';

const ESCALATE_DEFAULT_RESULT = 'Leo thang lên Admin xử lý';

const TARGET_STATUS: Record<ComplaintAction, ComplaintStatus> = {
  [ComplaintAction.ACCEPT]: ComplaintStatus.ACCEPTED,
  [ComplaintAction.REJECT]: ComplaintStatus.REJECTED,
  [ComplaintAction.ESCALATE]: ComplaintStatus.ESCALATED,
};

@Injectable()
export class ComplaintService {
  private readonly logger = new Logger(ComplaintService.name);

  constructor(
    private readonly complaintRepository: ReputationComplaintRepository,
    private readonly eventRepository: ReputationEventRepository,
    private readonly lookupRepository: ReputationLookupRepository,
    private readonly reputationService: ReputationService,
    private readonly notificationService: NotificationService,
    private readonly systemService: SystemService,
    private readonly reputationGateway: ReputationGateway,
  ) {}

  // #region Gửi, xem khiếu nại
  async createComplaint(
    userId: number,
    dto: TaoKhieuNaiDto,
  ): Promise<ComplaintResponseDto> {
    const event = await this.eventRepository.findById(dto.suKienGocId);
    if (!event) {
      throw new NotFoundException(ReputationErrorMessage.EVENT_NOT_FOUND);
    }
    if (event.userId !== userId) {
      throw new ForbiddenException(ReputationErrorMessage.EVENT_NOT_OWNED);
    }
    if (!VIOLATION_EVENT_TYPES.includes(event.eventType)) {
      throw new BadRequestException(
        ReputationErrorMessage.EVENT_NOT_COMPLAINABLE,
      );
    }
    if (await this.complaintRepository.existsUserComplaintForEvent(event.id)) {
      throw new BadRequestException(ReputationErrorMessage.ALREADY_COMPLAINED);
    }
    const windowMs = COMPLAINT_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    if (Date.now() - new Date(event.occurredAt).getTime() > windowMs) {
      throw new BadRequestException(
        ReputationErrorMessage.COMPLAINT_WINDOW_EXPIRED,
      );
    }

    const complaint = await this.complaintRepository.create({
      userId,
      originEventId: event.id,
      source: ComplaintSource.USER,
      reason: dto.lyDoKhieuNai.trim(),
      attachmentUrl: dto.anhDinhKem ?? null,
    });
    complaint.originEvent = event;

    this.reputationGateway.emitComplaintCreated(complaint);
    return toComplaintResponseDto(complaint);
  }

  async listMyComplaints(
    userId: number,
    query: PaginationQueryDto,
  ): Promise<ComplaintListResponseDto> {
    const [items, total] = await this.complaintRepository.findPageByUser(
      userId,
      query.page,
      query.limit,
    );
    return {
      items: items.map(toComplaintResponseDto),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async listComplaints(
    query: ListComplaintsQueryDto,
  ): Promise<StaffComplaintListResponseDto> {
    const [items, total] = await this.complaintRepository.findPage(
      { status: query.trangThai, source: query.nguon },
      query.page,
      query.limit,
    );
    return {
      items: items.map(toStaffComplaintResponseDto),
      total,
      page: query.page,
      limit: query.limit,
    };
  }
  // #endregion

  // #region Xử lý khiếu nại (web)
  // Bảo vệ chỉ xử lý PENDING, Admin chỉ xử lý ESCALATED
  async process(
    id: string,
    actor: RequestUser,
    action: ComplaintAction,
    dto: XuLyKhieuNaiDto,
    expectedStatus: ComplaintStatus.PENDING | ComplaintStatus.ESCALATED,
  ): Promise<StaffComplaintResponseDto> {
    const result = dto.ketQua?.trim() || null;
    if (action !== ComplaintAction.ESCALATE && !result) {
      throw new BadRequestException(ReputationErrorMessage.RESULT_REQUIRED);
    }

    const { complaint, refundEvent } =
      await this.reputationService.runInTransaction(async (manager) => {
        const locked = await this.complaintRepository.lockById(manager, id);
        if (!locked) {
          throw new NotFoundException(
            ReputationErrorMessage.COMPLAINT_NOT_FOUND,
          );
        }
        if (locked.status !== expectedStatus) {
          throw new BadRequestException(
            expectedStatus === ComplaintStatus.ESCALATED
              ? ReputationErrorMessage.COMPLAINT_NOT_ESCALATED
              : ReputationErrorMessage.COMPLAINT_NOT_PENDING,
          );
        }

        locked.status = TARGET_STATUS[action];
        locked.handledBy = actor.userId;
        locked.result = result ?? ESCALATE_DEFAULT_RESULT;
        locked.handledAt =
          action === ComplaintAction.ESCALATE ? null : new Date();

        const refunded =
          action === ComplaintAction.ACCEPT
            ? await this.refund(manager, locked, actor.userId)
            : null;
        const saved = await this.complaintRepository.saveResolution(
          manager,
          locked,
        );
        return { complaint: saved, refundEvent: refunded };
      });

    const refundedPoints = refundEvent?.impactPoints ?? 0;
    void this.audit(actor, action, complaint, refundedPoints);
    if (action !== ComplaintAction.ESCALATE) {
      void this.notifyUser(complaint, refundedPoints);
    }

    const reloaded = await this.complaintRepository.findByIdWithEvent(id);
    this.reputationGateway.emitComplaintUpdated(reloaded ?? complaint);
    return toStaffComplaintResponseDto(reloaded ?? complaint);
  }
  // #endregion

  // #region Hoàn điểm, thông báo, ghi log
  // Tạo sự kiện COMPLAINT_ACCEPTED mới - sự kiện vi phạm gốc giữ nguyên
  private async refund(
    manager: EntityManager,
    complaint: ReputationComplaint,
    actorId: number,
  ): Promise<ReputationEvent> {
    const origin = await this.eventRepository.findById(complaint.originEventId);
    if (!origin) {
      throw new NotFoundException(ReputationErrorMessage.EVENT_NOT_FOUND);
    }
    // Phiếu AI và khiếu nại của user có thể cùng trỏ 1 sự kiện - chỉ hoàn 1 lần
    // Khóa user trước khi kiểm tra để 2 khiếu nại cùng sự kiện không lọt qua đồng thời
    await this.lookupRepository.lockUser(manager, origin.userId);
    if (
      await this.complaintRepository.existsAcceptedForEvent(manager, origin.id)
    ) {
      throw new BadRequestException(ReputationErrorMessage.ALREADY_REFUNDED);
    }

    // Hoàn đúng số điểm đã thực trừ (có thể < mức phạt nếu lúc đó bị chặn ở 0)
    const refund = origin.pointsBefore - origin.pointsAfter;
    return this.reputationService.applyEvent(manager, {
      userId: origin.userId,
      loaiSuKien: ReputationEventType.COMPLAINT_ACCEPTED,
      diemAnhHuong: refund,
      khieuNaiId: complaint.id,
      nguoiXuLy: actorId,
      ghiChu: complaint.result ?? undefined,
    });
  }

  private async notifyUser(
    complaint: ReputationComplaint,
    refundedPoints: number,
  ): Promise<void> {
    const accepted = complaint.status === ComplaintStatus.ACCEPTED;
    try {
      await this.notificationService.send({
        userId: complaint.userId,
        type: NotificationType.VIOLATION_COMPLAINT_RESOLVED,
        title: accepted ? 'Khiếu nại được chấp nhận' : 'Khiếu nại bị từ chối',
        body: accepted
          ? `Bạn được hoàn ${refundedPoints} điểm uy tín. ${complaint.result ?? ''}`.trim()
          : `Lý do: ${complaint.result ?? ''}`,
        data: {
          complaintId: complaint.id,
          reputationEventId: complaint.originEventId,
          status: complaint.status,
        },
      });
    } catch (error) {
      this.logger.error(
        `Gửi thông báo khiếu nại thất bại: ${(error as Error).message}`,
      );
    }
  }

  // Nhật ký cho màn "Giám sát nhật ký hệ thống"
  private async audit(
    actor: RequestUser,
    action: ComplaintAction,
    complaint: ReputationComplaint,
    refundedPoints: number,
  ): Promise<void> {
    const refundText =
      action === ComplaintAction.ACCEPT ? `, hoàn ${refundedPoints} điểm` : '';
    await this.systemService.record({
      context: REPUTATION_AUDIT_CONTEXT,
      userId: actor.userId,
      message:
        `${actor.role} #${actor.userId} ${action} khiếu nại ${complaint.id} ` +
        `(user #${complaint.userId}, sự kiện ${complaint.originEventId})${refundText}. ` +
        `Kết quả: ${complaint.result ?? ''}`,
    });
  }
  // #endregion
}
