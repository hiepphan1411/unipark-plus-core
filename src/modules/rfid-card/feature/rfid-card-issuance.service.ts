import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { ADMIN_POLICY } from '../../admin/util/admin-parameters.policy';
import { assertRfidNoteLength } from '../util/rfid-note-validation.util';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { RfidCard } from '../../vehicle-checkin/data-access/rfid-card.entity';
import { RfidCardAction } from '../../admin/util/admin.constants';
import {
  AdminPageQueryDto,
  type Paginated,
} from '../../admin/dto/admin-common.dto';
import { SystemService } from '../../system/feature/system/system.service';
import { NotificationService } from '../../notification/feature/notification.service';
import { NotificationType } from '../../notification/util/notification.constants';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { RfidCardBatch } from '../data-access/rfid-card-batch.entity';
import { RfidCardRequest } from '../data-access/rfid-card-request.entity';
import {
  RfidCardBatchRepository,
  emptyCounts,
  takenFromCounts,
} from '../data-access/rfid-card-batch.repository';
import { RfidCardRequestRepository } from '../data-access/rfid-card-request.repository';
import { RfidCardOwnerRepository } from '../data-access/rfid-card-owner.repository';
import {
  AdminRfidCardBatchDto,
  AdminRfidCardRequestDto,
  CreateRfidCardBatchDto,
  IssueRfidCardRequestDto,
  ListRfidCardRequestsQueryDto,
  RejectRfidCardRequestDto,
  UpdateRfidCardBatchDto,
} from '../dto/rfid-card-issuance.dto';
import {
  OPEN_REQUEST_STATUSES,
  RFID_CARD_AUDIT_CONTEXT,
  RfidCardErrorMessage,
  RfidCardRequestStatus,
} from '../util/rfid-card.constants';
import { normalizeCardUid } from '../util/rfid-card-db.util';
import { lastFourOfUid } from '../util/rfid-card-status.util';
import { toAdminBatchDto, toAdminRequestDto } from '../util/rfid-card.mapper';

// Quản trị/bảo vệ: mở đợt đăng ký thẻ, duyệt yêu cầu và cấp thẻ (gắn UID thẻ thật cho tài khoản)
@Injectable()
export class RfidCardIssuanceService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly batches: RfidCardBatchRepository,
    private readonly requests: RfidCardRequestRepository,
    private readonly cards: RfidCardOwnerRepository,
    private readonly notificationService: NotificationService,
    private readonly systemService: SystemService,
    private readonly parameters: SystemParametersService,
  ) {}

  // ---------------------------------------------------------------------------
  // Đợt đăng ký
  // ---------------------------------------------------------------------------

  async listBatches(
    query: AdminPageQueryDto,
  ): Promise<Paginated<AdminRfidCardBatchDto>> {
    const [rows, total] = await this.batches.findPage(query.page, query.limit);
    const counts = await this.batches.countByStatus(rows.map((b) => b.id));
    const now = new Date();
    return {
      items: rows.map((batch) =>
        toAdminBatchDto(batch, counts.get(batch.id) ?? emptyCounts(), now),
      ),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async createBatch(
    dto: CreateRfidCardBatchDto,
    actor: RequestUser,
  ): Promise<AdminRfidCardBatchDto> {
    const policy = await this.parameters.readPolicy(ADMIN_POLICY);
    this.assertCapacity(dto.capacity, policy.maxBatchCapacity);
    const batch = Object.assign(new RfidCardBatch(), {
      name: dto.name.trim(),
      description: dto.description?.trim() || null,
      registrationStartAt: new Date(dto.registrationStartAt),
      registrationEndAt: new Date(dto.registrationEndAt),
      capacity: dto.capacity ?? null,
      pickupInfo: dto.pickupInfo?.trim() || null,
      closedAt: null,
      createdBy: actor.userId,
    });
    assertWindow(batch);
    const saved = await this.batches.save(batch);
    void this.audit(actor, `mở đợt đăng ký thẻ RFID "${saved.name}"`);
    return toAdminBatchDto(saved, emptyCounts());
  }

  async updateBatch(
    id: string,
    dto: UpdateRfidCardBatchDto,
    actor: RequestUser,
  ): Promise<AdminRfidCardBatchDto> {
    const batch = await this.requireBatch(id);
    const policy = await this.parameters.readPolicy(ADMIN_POLICY);
    this.assertCapacity(dto.capacity, policy.maxBatchCapacity);
    if (dto.name !== undefined) batch.name = dto.name.trim();
    if (dto.description !== undefined)
      batch.description = dto.description?.trim() || null;
    if (dto.registrationStartAt !== undefined)
      batch.registrationStartAt = new Date(dto.registrationStartAt);
    if (dto.registrationEndAt !== undefined)
      batch.registrationEndAt = new Date(dto.registrationEndAt);
    if (dto.pickupInfo !== undefined)
      batch.pickupInfo = dto.pickupInfo?.trim() || null;
    assertWindow(batch);

    const counts =
      (await this.batches.countByStatus([batch.id])).get(batch.id) ??
      emptyCounts();
    if (dto.capacity !== undefined) {
      const capacity = dto.capacity ?? null;
      // Không cắt bớt suất của người đã đăng ký
      if (capacity !== null && capacity < takenFromCounts(counts)) {
        throw new BadRequestException(
          RfidCardErrorMessage.BATCH_CAPACITY_TOO_LOW,
        );
      }
      batch.capacity = capacity;
    }
    const saved = await this.batches.save(batch);
    void this.audit(actor, `sửa đợt đăng ký thẻ RFID "${saved.name}"`);
    return toAdminBatchDto(saved, counts);
  }

  /** Đóng sớm: ngừng nhận đăng ký mới, yêu cầu đã nhận vẫn được duyệt/cấp bình thường */
  async closeBatch(
    id: string,
    actor: RequestUser,
  ): Promise<AdminRfidCardBatchDto> {
    const batch = await this.requireBatch(id);
    if (batch.closedAt) {
      throw new ConflictException(RfidCardErrorMessage.BATCH_ALREADY_CLOSED);
    }
    batch.closedAt = new Date();
    const saved = await this.batches.save(batch);
    const counts =
      (await this.batches.countByStatus([batch.id])).get(batch.id) ??
      emptyCounts();
    void this.audit(actor, `đóng đợt đăng ký thẻ RFID "${saved.name}"`);
    return toAdminBatchDto(saved, counts);
  }

  async deleteBatch(
    id: string,
    actor: RequestUser,
  ): Promise<{ status: string }> {
    const batch = await this.requireBatch(id);
    if (await this.batches.hasRequests(id)) {
      throw new ConflictException(RfidCardErrorMessage.BATCH_HAS_REQUESTS);
    }
    await this.batches.delete(id);
    void this.audit(actor, `xoá đợt đăng ký thẻ RFID "${batch.name}"`);
    return { status: 'deleted' };
  }

  // ---------------------------------------------------------------------------
  // Yêu cầu cấp thẻ
  // ---------------------------------------------------------------------------

  async listRequests(
    query: ListRfidCardRequestsQueryDto,
  ): Promise<Paginated<AdminRfidCardRequestDto>> {
    const [rows, total] = await this.requests.findPage(
      query,
      query.page,
      query.limit,
    );
    return {
      items: rows.map(toAdminRequestDto),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async approve(
    id: string,
    actor: RequestUser,
  ): Promise<AdminRfidCardRequestDto> {
    await this.dataSource.transaction(async (manager) => {
      const request = await this.requests.lockById(manager, id);
      if (!request) {
        throw new NotFoundException(RfidCardErrorMessage.REQUEST_NOT_FOUND);
      }
      if (request.status !== RfidCardRequestStatus.PENDING) {
        throw new ConflictException(
          RfidCardErrorMessage.REQUEST_NOT_PROCESSABLE,
        );
      }
      request.status = RfidCardRequestStatus.APPROVED;
      request.approvedAt = new Date();
      request.processedBy = actor.userId;
      await this.requests.save(manager, request);
    });

    const result = await this.reload(id);
    const pickup = result.batch?.pickupInfo;
    void this.notify(
      result,
      'Yêu cầu cấp thẻ RFID đã được duyệt',
      pickup
        ? `Thẻ của bạn đang được chuẩn bị. ${pickup}`
        : 'Thẻ của bạn đang được chuẩn bị, bãi xe sẽ báo khi có thể nhận thẻ.',
    );
    void this.audit(actor, `duyệt yêu cầu cấp thẻ RFID #${id}`);
    return toAdminRequestDto(result);
  }

  async reject(
    id: string,
    dto: RejectRfidCardRequestDto,
    actor: RequestUser,
  ): Promise<AdminRfidCardRequestDto> {
    const policy = await this.parameters.readPolicy(ADMIN_POLICY);
    assertRfidNoteLength(dto.reason, policy.rfidNoteMaxLength);
    const reason = dto.reason.trim();
    await this.dataSource.transaction(async (manager) => {
      const request = await this.requests.lockById(manager, id);
      if (!request) {
        throw new NotFoundException(RfidCardErrorMessage.REQUEST_NOT_FOUND);
      }
      if (!OPEN_REQUEST_STATUSES.includes(request.status)) {
        throw new ConflictException(
          RfidCardErrorMessage.REQUEST_NOT_PROCESSABLE,
        );
      }
      request.status = RfidCardRequestStatus.REJECTED;
      request.rejectReason = reason;
      request.rejectedAt = new Date();
      request.processedBy = actor.userId;
      await this.requests.save(manager, request);
    });

    const result = await this.reload(id);
    void this.notify(
      result,
      'Yêu cầu cấp thẻ RFID bị từ chối',
      `Lý do: ${reason}`,
    );
    void this.audit(actor, `từ chối yêu cầu cấp thẻ RFID #${id}`);
    return toAdminRequestDto(result);
  }

  /**
   * Cấp thẻ: gắn UID thẻ thật cho tài khoản (giống "Gán thẻ" ở màn quản lý thẻ) và đóng yêu cầu.
   * UID đang thuộc người khác -> 409 CARD_ALREADY_OWNED kèm chủ hiện tại, không gán đè.
   */
  async issue(
    id: string,
    dto: IssueRfidCardRequestDto,
    actor: RequestUser,
  ): Promise<AdminRfidCardRequestDto> {
    const cardUid = normalizeCardUid(dto.cardUid);
    if (!cardUid) {
      throw new BadRequestException(RfidCardErrorMessage.CARD_UID_REQUIRED);
    }

    await this.dataSource.transaction(async (manager) => {
      const request = await this.requests.lockById(manager, id);
      if (!request) {
        throw new NotFoundException(RfidCardErrorMessage.REQUEST_NOT_FOUND);
      }
      if (!OPEN_REQUEST_STATUSES.includes(request.status)) {
        throw new ConflictException(
          RfidCardErrorMessage.REQUEST_NOT_PROCESSABLE,
        );
      }

      const existing = await this.cards.lockByUid(manager, cardUid);
      if (existing?.isActive && existing.userId !== request.userId) {
        const owner = await this.cards.findUser(existing.userId);
        // Cùng dạng lỗi với POST /admin/rfid-cards/assign để web dùng chung cách hiển thị
        throw new ConflictException({
          message: RfidCardErrorMessage.CARD_OWNED,
          data: {
            errorCode: RfidCardErrorMessage.CARD_OWNED,
            currentOwner: owner
              ? {
                  id: owner.id,
                  fullName: owner.fullName,
                  email: owner.email,
                  phoneNumber: owner.phoneNumber,
                }
              : null,
          },
        });
      }

      const now = new Date();
      const card = existing ?? Object.assign(new RfidCard(), { cardUid });
      card.userId = request.userId;
      card.isActive = true;
      card.lockedAt = null;
      card.lostAt = null;
      card.issuedAt = now;
      card.user = undefined;
      const saved = await this.cards.saveCard(manager, card);
      await this.cards.deactivateOthers(manager, request.userId, saved.id);
      await this.cards.addHistory(manager, {
        cardUid,
        userId: request.userId,
        action: RfidCardAction.ASSIGN,
        actorId: actor.userId,
        note: `Cấp theo yêu cầu #${request.id}`,
      });

      request.status = RfidCardRequestStatus.ISSUED;
      request.cardUid = cardUid;
      request.issuedAt = now;
      request.approvedAt = request.approvedAt ?? now;
      request.processedBy = actor.userId;
      await this.requests.save(manager, request);
    });

    const result = await this.reload(id);
    void this.notify(
      result,
      'Thẻ RFID mới đã sẵn sàng',
      `Thẻ •••• ${lastFourOfUid(cardUid)} đã được kích hoạt, bạn có thể quẹt thẻ ra vào bãi ngay.`,
    );
    void this.audit(
      actor,
      `cấp thẻ RFID ${cardUid} cho tài khoản #${result.userId} (yêu cầu #${id})`,
    );
    return toAdminRequestDto(result);
  }

  private assertCapacity(
    capacity: number | null | undefined,
    limit: number,
  ): void {
    if (
      capacity != null &&
      (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > limit)
    ) {
      throw new BadRequestException(
        `Sức chứa đợt RFID phải là số nguyên từ 1 đến ${limit}, hoặc để trống để không giới hạn.`,
      );
    }
  }

  private async requireBatch(id: string): Promise<RfidCardBatch> {
    const batch = await this.batches.findById(id);
    if (!batch) {
      throw new NotFoundException(RfidCardErrorMessage.BATCH_NOT_FOUND);
    }
    return batch;
  }

  private async reload(id: string): Promise<RfidCardRequest> {
    const request = await this.requests.findWithRelations(id);
    if (!request) {
      throw new NotFoundException(RfidCardErrorMessage.REQUEST_NOT_FOUND);
    }
    return request;
  }

  private notify(
    request: RfidCardRequest,
    title: string,
    body: string,
  ): Promise<void> {
    return this.notificationService.send({
      userId: request.userId,
      type: NotificationType.RFID_CARD_REQUEST_UPDATED,
      title,
      body,
      data: { requestId: request.id, status: request.status },
    });
  }

  private audit(actor: RequestUser, action: string): Promise<void> {
    return this.systemService.record({
      context: RFID_CARD_AUDIT_CONTEXT,
      userId: actor.userId,
      message: `${actor.role} #${actor.userId} ${action}`,
    });
  }
}

function assertWindow(batch: RfidCardBatch): void {
  if (batch.registrationEndAt <= batch.registrationStartAt) {
    throw new BadRequestException(RfidCardErrorMessage.BATCH_TIME_INVALID);
  }
}
