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
import { DataSource, EntityManager } from 'typeorm';
import { RfidCard } from '../../vehicle-checkin/data-access/rfid-card.entity';
import { RfidCardAction } from '../../admin/util/admin.constants';
import { SystemService } from '../../system/feature/system/system.service';
import { RfidCardOwnerRepository } from '../data-access/rfid-card-owner.repository';
import {
  RfidCardBatchRepository,
  takenFromCounts,
  emptyCounts,
} from '../data-access/rfid-card-batch.repository';
import { RfidCardRequestRepository } from '../data-access/rfid-card-request.repository';
import { RfidCardRequest } from '../data-access/rfid-card-request.entity';
import {
  MyRfidCardDto,
  MyRfidCardOverviewDto,
  MyRfidCardRequestDto,
  RegisterRfidCardDto,
  ReportLostRfidCardDto,
} from '../dto/my-rfid-card.dto';
import {
  MY_REQUEST_HISTORY_LIMIT,
  RFID_CARD_AUDIT_CONTEXT,
  RfidCardBatchStatus,
  RfidCardErrorMessage,
  RfidCardRequestStatus,
  RfidCardRequestType,
  RfidRegisterBlockReason,
} from '../util/rfid-card.constants';
import {
  getBatchStatus,
  isUsableCard,
  lastFourOfUid,
} from '../util/rfid-card-status.util';
import { isUniqueViolation } from '../util/rfid-card-db.util';
import {
  toBatchSummaryDto,
  toMyRequestDto,
  toMyRfidCardDto,
} from '../util/rfid-card.mapper';

// Màn "Thẻ của tôi" trên app: chủ thẻ tự khoá/mở khoá, báo mất và đăng ký thẻ mới theo đợt
@Injectable()
export class MyRfidCardService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly cards: RfidCardOwnerRepository,
    private readonly batches: RfidCardBatchRepository,
    private readonly requests: RfidCardRequestRepository,
    private readonly systemService: SystemService,
    private readonly parameters: SystemParametersService,
  ) {}

  // #region Thẻ của tôi
  async getOverview(userId: number): Promise<MyRfidCardOverviewDto> {
    const now = new Date();
    const [holderName, cards, recent, openRequest, batches] = await Promise.all(
      [
        this.cards.findHolderName(userId),
        this.cards.findByUser(userId),
        this.requests.findRecentByUser(userId, MY_REQUEST_HISTORY_LIMIT),
        this.requests.findOpenByUser(userId),
        this.batches.findVisibleForMembers(now),
      ],
    );
    const counts = await this.batches.countByStatus(batches.map((b) => b.id));

    const registerBlockedReason = cards.some(isUsableCard)
      ? RfidRegisterBlockReason.HAS_USABLE_CARD
      : openRequest
        ? RfidRegisterBlockReason.HAS_OPEN_REQUEST
        : null;

    return {
      holderName,
      cards: cards.map(toMyRfidCardDto),
      openRequest: openRequest ? toMyRequestDto(openRequest) : null,
      requests: recent.map(toMyRequestDto),
      batches: batches.map((batch) =>
        toBatchSummaryDto(
          batch,
          takenFromCounts(counts.get(batch.id) ?? emptyCounts()),
          now,
        ),
      ),
      canRegister: registerBlockedReason === null,
      registerBlockedReason,
    };
  }
  // #endregion

  // #region Khoá, mở, báo mất thẻ
  lock(userId: number, cardId: string): Promise<MyRfidCardDto> {
    return this.mutateOwnCard(userId, cardId, RfidCardAction.LOCK, (card) => {
      if (card.lockedAt) {
        throw new ConflictException(RfidCardErrorMessage.CARD_ALREADY_LOCKED);
      }
      card.lockedAt = new Date();
    });
  }

  unlock(userId: number, cardId: string): Promise<MyRfidCardDto> {
    return this.mutateOwnCard(userId, cardId, RfidCardAction.UNLOCK, (card) => {
      if (!card.lockedAt) {
        throw new ConflictException(RfidCardErrorMessage.CARD_NOT_LOCKED);
      }
      card.lockedAt = null;
    });
  }

  /**
   * Báo mất là vô hiệu vĩnh viễn (is_active = false): người nhặt được không quẹt vào bãi được nữa,
   * UID được quản trị thu về gán lại khi có người mang thẻ tới trả.
   */
  async reportLost(
    userId: number,
    cardId: string,
    dto: ReportLostRfidCardDto,
  ): Promise<MyRfidCardDto> {
    const policy = await this.parameters.readPolicy(ADMIN_POLICY);
    assertRfidNoteLength(dto.note, policy.rfidNoteMaxLength);
    return this.mutateOwnCard(
      userId,
      cardId,
      RfidCardAction.REPORT_LOST,
      (card) => {
        const now = new Date();
        card.isActive = false;
        card.lostAt = now;
        card.lockedAt = card.lockedAt ?? now;
      },
      dto.note?.trim() || null,
    );
  }
  // #endregion

  // #region Đăng ký thẻ
  async register(
    userId: number,
    dto: RegisterRfidCardDto,
  ): Promise<MyRfidCardRequestDto> {
    const policy = await this.parameters.readPolicy(ADMIN_POLICY);
    assertRfidNoteLength(dto.note, policy.rfidNoteMaxLength);
    let saved: RfidCardRequest;
    try {
      saved = await this.dataSource.transaction(async (manager) => {
        await this.assertCanRegister(manager, userId);

        const batch = await this.batches.lockById(manager, dto.batchId);
        if (!batch) {
          throw new NotFoundException(RfidCardErrorMessage.BATCH_NOT_FOUND);
        }
        const taken = await this.batches.countTaken(manager, batch.id);
        const status = getBatchStatus(batch, taken);
        if (status === RfidCardBatchStatus.FULL) {
          throw new ConflictException(RfidCardErrorMessage.BATCH_FULL);
        }
        if (status !== RfidCardBatchStatus.OPEN) {
          throw new BadRequestException(RfidCardErrorMessage.BATCH_NOT_OPEN);
        }

        const lostCard = await this.cards.findLatestLost(userId, manager);
        const request = Object.assign(new RfidCardRequest(), {
          batchId: batch.id,
          userId,
          type: lostCard
            ? RfidCardRequestType.REPLACEMENT
            : RfidCardRequestType.NEW,
          status: RfidCardRequestStatus.PENDING,
          note: dto.note?.trim() || null,
          replacedCardUid: lostCard?.cardUid ?? null,
        });
        const created = await this.requests.save(manager, request);
        created.batch = batch;
        return created;
      });
    } catch (error) {
      // Hai lần bấm đăng ký song song cùng lọt bước kiểm tra - partial unique index chặn lần sau
      if (isUniqueViolation(error)) {
        throw new ConflictException(RfidCardErrorMessage.HAS_OPEN_REQUEST);
      }
      throw error;
    }

    void this.audit(
      userId,
      `đăng ký thẻ RFID ở đợt "${saved.batch?.name ?? saved.batchId}"`,
    );
    return toMyRequestDto(saved);
  }

  async cancelRequest(
    userId: number,
    requestId: string,
  ): Promise<MyRfidCardRequestDto> {
    const saved = await this.dataSource.transaction(async (manager) => {
      const request = await this.requests.lockById(manager, requestId);
      if (!request || request.userId !== userId) {
        throw new NotFoundException(RfidCardErrorMessage.REQUEST_NOT_FOUND);
      }
      // Đã duyệt nghĩa là thẻ đang được in - huỷ lúc này phải qua quản trị
      if (request.status !== RfidCardRequestStatus.PENDING) {
        throw new ConflictException(
          RfidCardErrorMessage.REQUEST_NOT_CANCELLABLE,
        );
      }
      request.status = RfidCardRequestStatus.CANCELLED;
      request.cancelledAt = new Date();
      return this.requests.save(manager, request);
    });
    const withBatch = await this.requests.findWithRelations(saved.id);
    void this.audit(userId, `huỷ yêu cầu cấp thẻ RFID #${saved.id}`);
    return toMyRequestDto(withBatch ?? saved);
  }
  // #endregion

  // #region Hàm phụ
  private async assertCanRegister(
    manager: EntityManager,
    userId: number,
  ): Promise<void> {
    if (await this.cards.hasUsableCard(userId, manager)) {
      throw new ConflictException(RfidCardErrorMessage.HAS_USABLE_CARD);
    }
    if (await this.requests.findOpenByUser(userId, manager)) {
      throw new ConflictException(RfidCardErrorMessage.HAS_OPEN_REQUEST);
    }
  }

  /** Khoá dòng thẻ của chính chủ, áp thay đổi, ghi lịch sử thẻ - dùng chung cho khoá/mở/báo mất */
  private async mutateOwnCard(
    userId: number,
    cardId: string,
    action: RfidCardAction,
    apply: (card: RfidCard) => void,
    note: string | null = null,
  ): Promise<MyRfidCardDto> {
    const saved = await this.dataSource.transaction(async (manager) => {
      const card = await this.cards.lockOwnedCard(manager, cardId, userId);
      if (!card) {
        throw new NotFoundException(RfidCardErrorMessage.CARD_NOT_FOUND);
      }
      if (!card.isActive) {
        throw new ConflictException(RfidCardErrorMessage.CARD_NOT_USABLE);
      }
      apply(card);
      const updated = await this.cards.saveCard(manager, card);
      await this.cards.addHistory(manager, {
        cardUid: card.cardUid,
        userId,
        action,
        actorId: userId,
        note,
      });
      return updated;
    });
    void this.audit(
      userId,
      `${ACTION_LABEL[action]} thẻ RFID •••• ${lastFourOfUid(saved.cardUid)}`,
    );
    return toMyRfidCardDto(saved);
  }

  private audit(userId: number, message: string): Promise<void> {
    return this.systemService.record({
      context: RFID_CARD_AUDIT_CONTEXT,
      userId,
      message: `Người dùng #${userId} ${message}`,
    });
  }
  // #endregion
}

const ACTION_LABEL: Partial<Record<RfidCardAction, string>> = {
  [RfidCardAction.LOCK]: 'khoá',
  [RfidCardAction.UNLOCK]: 'mở khoá',
  [RfidCardAction.REPORT_LOST]: 'báo mất',
};
