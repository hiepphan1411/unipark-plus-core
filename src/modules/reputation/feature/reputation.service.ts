import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { ReputationEvent } from '../data-access/reputation-event.entity';
import { ReputationEventRepository } from '../data-access/reputation-event.repository';
import { ReputationComplaintRepository } from '../data-access/reputation-complaint.repository';
import { ReputationLookupRepository } from '../data-access/reputation-lookup.repository';
import { GhiNhanSuKienDto } from '../dto/ghi-nhan-su-kien.dto';
import { ViolationWebhookDto } from '../dto/violation-webhook.dto';
import {
  AdminReputationEventListResponseDto,
  ReputationEventListResponseDto,
} from '../dto/reputation-event-response.dto';
import {
  AdminUserScoreResponseDto,
  ReputationSummaryResponseDto,
} from '../dto/reputation-summary-response.dto';
import {
  ListReputationEventsQueryDto,
  PaginationQueryDto,
} from '../dto/reputation-query.dto';
import {
  ComplaintSource,
  DIEM_UY_TIN_TOI_THIEU,
  EVENT_TYPES_REQUIRING_NOTE,
  NHAN_SU_KIEN,
  REPUTATION_MODULE_NAME,
  ReputationErrorMessage,
  ReputationEventType,
  SYSTEM_REVIEW_REASON,
  VIOLATION_EVENT_TYPES,
  VIOLATION_LEVEL_TO_EVENT,
} from '../util/reputation.constants';
import {
  toAdminReputationEventResponseDto,
  toReputationEventResponseDto,
  toReputationStatusLabel,
  toStaffComplaintResponseDto,
} from '../util/reputation.mapper';
import { NotificationService } from '../../notification/feature/notification.service';
import { NotificationType } from '../../notification/util/notification.constants';
import { ReputationGateway } from './reputation.gateway';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import {
  REPUTATION_POLICY,
  ReputationBenefits,
  ReputationPolicyValues,
  reputationLevels,
  resolveBenefits,
} from '../util/reputation-parameters.policy';

export type GhiNhanSuKienParams = Omit<GhiNhanSuKienDto, 'nguoiXuLy'> & {
  nguoiXuLy?: number | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

function startOfVietnamDay(now = Date.now()): Date {
  return new Date(
    Math.floor((now + VIETNAM_OFFSET_MS) / DAY_MS) * DAY_MS - VIETNAM_OFFSET_MS,
  );
}

@Injectable()
export class ReputationService {
  private readonly logger = new Logger(ReputationService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly eventRepository: ReputationEventRepository,
    private readonly complaintRepository: ReputationComplaintRepository,
    private readonly lookupRepository: ReputationLookupRepository,
    private readonly notificationService: NotificationService,
    private readonly reputationGateway: ReputationGateway,
    private readonly parameters: SystemParametersService,
  ) {}

  ping(): { status: string; module: string } {
    return { status: 'ok', module: REPUTATION_MODULE_NAME };
  }

  // ---------------------------------------------------------------------------
  // API nội bộ - VehicleCheckinModule, webhook AI gọi
  // ---------------------------------------------------------------------------

  // Ghi 1 sự kiện trong transaction riêng rồi mới báo cho user (không chặn transaction)
  async ghiNhanSuKien(params: GhiNhanSuKienParams): Promise<ReputationEvent> {
    const event = await this.runInTransaction((manager) =>
      this.applyEvent(manager, params),
    );
    void this.notifyScoreChanged(event);
    return event;
  }

  // Nơi DUY NHẤT được đổi users.reputation_point - chạy trong transaction của caller
  async applyEvent(
    manager: EntityManager,
    params: GhiNhanSuKienParams,
  ): Promise<ReputationEvent> {
    const note = params.ghiChu?.trim() || null;
    if (EVENT_TYPES_REQUIRING_NOTE.includes(params.loaiSuKien) && !note) {
      throw new BadRequestException(ReputationErrorMessage.NOTE_REQUIRED);
    }

    // Khóa dòng user: các lệnh ghi đồng thời cho cùng user sẽ chạy tuần tự
    const user = await this.lookupRepository.lockUser(manager, params.userId);
    if (!user) {
      throw new NotFoundException(ReputationErrorMessage.USER_NOT_FOUND);
    }

    const policy = await this.parameters.readPolicy(REPUTATION_POLICY, manager);
    const impact = this.resolveImpact(params, policy);
    const pointsBefore = user.reputationPoint;
    const pointsAfter =
      impact > 0
        ? Math.max(
            pointsBefore,
            Math.min(policy.maxPoints, pointsBefore + impact),
          )
        : Math.max(DIEM_UY_TIN_TOI_THIEU, pointsBefore + impact);

    const event = await this.eventRepository.create(manager, {
      userId: params.userId,
      eventType: params.loaiSuKien,
      impactPoints: impact,
      pointsBefore,
      pointsAfter,
      cameraId: params.cameraId ?? null,
      evidenceUrl: params.anhMinhChung ?? null,
      handledBy: params.nguoiXuLy ?? null,
      note,
      complaintId: params.khieuNaiId ?? null,
    });
    await this.lookupRepository.setReputationPoint(
      manager,
      params.userId,
      pointsAfter,
    );
    return event;
  }

  private resolveImpact(
    params: GhiNhanSuKienParams,
    policy: ReputationPolicyValues,
  ): number {
    if (params.loaiSuKien === ReputationEventType.COMPLAINT_ACCEPTED) {
      return params.diemAnhHuong ?? 0;
    }
    const points: Record<
      Exclude<ReputationEventType, ReputationEventType.COMPLAINT_ACCEPTED>,
      number
    > = {
      CHECKIN_CLEAN: policy.cleanCheckinPoints,
      VIOLATION_MINOR: policy.minorPenalty,
      VIOLATION_MODERATE: policy.moderatePenalty,
      VIOLATION_SEVERE: policy.severePenalty,
      FRAUD_SUSPECTED: policy.fraudPenalty,
      OVERNIGHT_STAY: policy.overnightPenalty,
    };
    return points[params.loaiSuKien];
  }

  /** Cộng điểm lượt ra sạch, bỏ qua khi đã đủ số lượt trong ngày hoặc đã chạm điểm tối đa. */
  async awardCleanCheckout(userId: number): Promise<ReputationEvent | null> {
    const policy = await this.parameters.readPolicy(REPUTATION_POLICY);
    if (policy.cleanCheckinPoints === 0 || policy.cleanDailyCap === 0)
      return null;
    const user = await this.lookupRepository.findUserById(userId);
    if (!user || user.reputationPoint >= policy.maxPoints) return null;
    const counts = await this.eventRepository.countByTypeSince(
      userId,
      startOfVietnamDay(),
      [ReputationEventType.CHECKIN_CLEAN],
    );
    if ((counts.CHECKIN_CLEAN ?? 0) >= policy.cleanDailyCap) return null;
    return this.ghiNhanSuKien({
      userId,
      loaiSuKien: ReputationEventType.CHECKIN_CLEAN,
    });
  }

  async getBenefits(userId: number): Promise<ReputationBenefits> {
    const [user, policy] = await Promise.all([
      this.lookupRepository.findUserById(userId),
      this.parameters.readPolicy(REPUTATION_POLICY),
    ]);
    if (!user)
      throw new NotFoundException(ReputationErrorMessage.USER_NOT_FOUND);
    return resolveBenefits(user.reputationPoint, policy);
  }

  // Không throw - NotificationService.send tự nuốt lỗi từng kênh
  private async notifyScoreChanged(event: ReputationEvent): Promise<void> {
    // Cộng điểm check-in sạch diễn ra mỗi lượt ra - không spam thông báo
    if (event.eventType === ReputationEventType.CHECKIN_CLEAN) {
      return;
    }
    const isRefund = event.eventType === ReputationEventType.COMPLAINT_ACCEPTED;
    const delta = event.pointsAfter - event.pointsBefore;
    try {
      await this.notificationService.send({
        userId: event.userId,
        type: isRefund
          ? NotificationType.VIOLATION_COMPLAINT_RESOLVED
          : NotificationType.VIOLATION_DETECTED,
        title: isRefund ? 'Đã hoàn điểm uy tín' : 'Điểm uy tín thay đổi',
        body:
          `${NHAN_SU_KIEN[event.eventType]}: ${delta >= 0 ? '+' : ''}${delta} điểm. ` +
          `Điểm hiện tại: ${event.pointsAfter}.`,
        data: { reputationEventId: event.id, eventType: event.eventType },
      });
    } catch (error) {
      this.logger.error(
        `Gửi thông báo uy tín thất bại: ${(error as Error).message}`,
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Webhook AI Service
  // ---------------------------------------------------------------------------

  async handleViolationWebhook(
    dto: ViolationWebhookDto,
  ): Promise<{ eventId: string; complaintId: string }> {
    const userId = await this.resolveViolator(dto);
    if (!(await this.lookupRepository.cameraExists(dto.cameraId))) {
      throw new NotFoundException(ReputationErrorMessage.CAMERA_NOT_FOUND);
    }
    return this.recordSystemViolation({
      userId,
      violationLevel: dto.violationLevel,
      cameraId: dto.cameraId,
      anhMinhChung: dto.imageUrl,
    });
  }

  /**
   * Vi phạm do hệ thống tự phát hiện (webhook AI, giám sát đậu xe): trừ điểm ngay và tạo phiếu
   * SYSTEM_REVIEW để bảo vệ xem lại - bác bỏ phiếu là hoàn điểm.
   */
  async recordSystemViolation(params: {
    userId: number;
    violationLevel: 1 | 2 | 3;
    cameraId: string | null;
    anhMinhChung: string | null;
    ghiChu?: string | null;
  }): Promise<{ eventId: string; complaintId: string }> {
    const { userId } = params;
    // Ghi vi phạm + phiếu chờ bảo vệ duyệt cùng 1 transaction để không có sự kiện "mồ côi"
    const { event, complaint } = await this.runInTransaction(
      async (manager) => {
        const created = await this.applyEvent(manager, {
          userId,
          loaiSuKien: VIOLATION_LEVEL_TO_EVENT[params.violationLevel],
          cameraId: params.cameraId ?? undefined,
          anhMinhChung: params.anhMinhChung ?? undefined,
          ghiChu: params.ghiChu ?? undefined,
        });
        const review = await this.complaintRepository.create(
          {
            userId,
            originEventId: created.id,
            source: ComplaintSource.SYSTEM_REVIEW,
            reason: SYSTEM_REVIEW_REASON,
            attachmentUrl: null,
          },
          manager,
        );
        return { event: created, complaint: review };
      },
    );

    void this.notifyScoreChanged(event);
    complaint.originEvent = event;
    this.reputationGateway.emitViolation({
      event: toAdminReputationEventResponseDto(event),
      complaint: toStaffComplaintResponseDto(complaint),
    });
    return { eventId: event.id, complaintId: complaint.id };
  }

  private async resolveViolator(dto: ViolationWebhookDto): Promise<number> {
    if (dto.userId !== undefined) {
      return dto.userId;
    }
    if (dto.vehicleId === undefined) {
      throw new BadRequestException(ReputationErrorMessage.TARGET_REQUIRED);
    }
    const ownerId = await this.lookupRepository.findVehicleOwnerId(
      dto.vehicleId,
    );
    if (ownerId === null) {
      throw new NotFoundException(
        ReputationErrorMessage.VEHICLE_OWNER_NOT_FOUND,
      );
    }
    return ownerId;
  }

  // ---------------------------------------------------------------------------
  // SV/GV
  // ---------------------------------------------------------------------------

  async getMySummary(userId: number): Promise<ReputationSummaryResponseDto> {
    const user = await this.lookupRepository.findUserById(userId);
    if (!user) {
      throw new NotFoundException(ReputationErrorMessage.USER_NOT_FOUND);
    }
    return this.buildSummary(userId, user.reputationPoint);
  }

  async getMyHistory(
    userId: number,
    query: PaginationQueryDto,
  ): Promise<ReputationEventListResponseDto> {
    const [events, total] = await this.eventRepository.findPage(
      { userId },
      query.page,
      query.limit,
    );
    return {
      items: events.map(toReputationEventResponseDto),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  private async buildSummary(
    userId: number,
    points: number,
  ): Promise<ReputationSummaryResponseDto> {
    const policy = await this.parameters.readPolicy(REPUTATION_POLICY);
    const since = new Date(Date.now() - policy.summaryWindowDays * DAY_MS);
    const counts = await this.eventRepository.countByTypeSince(
      userId,
      since,
      VIOLATION_EVENT_TYPES,
    );
    const benefits = resolveBenefits(points, policy);
    return {
      diemUyTin: points,
      nhanTinhTrang: toReputationStatusLabel(points, reputationLevels(policy)),
      hang: benefits.tier,
      quyenLoi: {
        giamPhiLuot: benefits.feeDiscountPercent,
        giamGiaGoi: benefits.packageDiscountPercent,
        hanMucNo: benefits.debtLimit,
        canBaoVeXacNhan: benefits.requiresGuardApproval,
      },
      diemToiDa: policy.maxPoints,
      soNgayThongKe: policy.summaryWindowDays,
      viPham: {
        mucNhe: counts[ReputationEventType.VIOLATION_MINOR] ?? 0,
        mucTrungBinh: counts[ReputationEventType.VIOLATION_MODERATE] ?? 0,
        mucNghiemTrong: counts[ReputationEventType.VIOLATION_SEVERE] ?? 0,
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Admin - chỉ đọc
  // ---------------------------------------------------------------------------

  async listAllEvents(
    query: ListReputationEventsQueryDto,
  ): Promise<AdminReputationEventListResponseDto> {
    const [events, total] = await this.eventRepository.findPage(
      {
        userId: query.userId,
        eventType: query.loaiSuKien,
        from: query.tuNgay,
        to: query.denNgay,
      },
      query.page,
      query.limit,
    );
    return {
      items: events.map(toAdminReputationEventResponseDto),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async getUserScore(
    userId: number,
    query: PaginationQueryDto,
  ): Promise<AdminUserScoreResponseDto> {
    const user = await this.lookupRepository.findUserById(userId);
    if (!user) {
      throw new NotFoundException(ReputationErrorMessage.USER_NOT_FOUND);
    }
    const summary = await this.buildSummary(userId, user.reputationPoint);
    const lichSu = await this.listAllEvents({ ...query, userId });
    return {
      ...summary,
      userId: user.id,
      hoTen: user.fullName,
      email: user.email,
      lichSu,
    };
  }

  // Complaint service dùng chung để xử lý khiếu nại + hoàn điểm trong 1 transaction
  async runInTransaction<T>(
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      const result = await work(queryRunner.manager);
      await queryRunner.commitTransaction();
      return result;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
