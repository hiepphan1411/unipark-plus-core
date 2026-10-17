import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AdminRfidRepository } from '../data-access/admin-rfid.repository';
import { AdminUserRepository } from '../data-access/admin-user.repository';
import {
  AssignRfidCardDto,
  ListRfidCardsQueryDto,
  RfidAssignResultDto,
  RfidCardItemDto,
  RfidCardLookupDto,
  RfidHistoryItemDto,
} from '../dto/admin-rfid.dto';
import { AdminPageQueryDto, type Paginated } from '../dto/admin-common.dto';
import { AdminErrorMessage, RfidCardAction } from '../util/admin.constants';
import {
  toRfidCardItem,
  toRfidHistoryItem,
  toRfidOwner,
} from '../util/admin.mapper';
import { AdminAuditService } from './admin-audit.service';
import { RfidCard } from '../../vehicle-checkin/data-access/rfid-card.entity';
import { UserStatus } from '../../auth/util/auth.constants';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

// UID gõ tay hay lẫn khoảng trắng/chữ thường - chuẩn hóa trước khi so
function normalizeUid(cardUid: string): string {
  return cardUid.replace(/\s+/g, '').toUpperCase();
}

@Injectable()
export class AdminRfidService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly repository: AdminRfidRepository,
    private readonly userRepository: AdminUserRepository,
    private readonly audit: AdminAuditService,
  ) {}

  async list(
    query: ListRfidCardsQueryDto,
  ): Promise<Paginated<RfidCardItemDto>> {
    const [cards, total] = await this.repository.findPage(
      query,
      query.page,
      query.limit,
    );
    return {
      items: cards.map(toRfidCardItem),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async lookup(rawUid: string): Promise<RfidCardLookupDto> {
    const cardUid = normalizeUid(rawUid);
    const card = await this.repository.findByUid(cardUid);
    return {
      cardUid,
      exists: !!card,
      isActive: card?.isActive ?? false,
      // Thẻ đã thu hồi coi như tự do - gán lại được ngay
      owner:
        card?.isActive && card.user && !card.user.isDelete
          ? toRfidOwner(card.user)
          : null,
    };
  }

  async assign(
    dto: AssignRfidCardDto,
    actor: RequestUser,
  ): Promise<RfidAssignResultDto> {
    const cardUid = normalizeUid(dto.cardUid);
    if (!cardUid)
      throw new BadRequestException(AdminErrorMessage.CARD_NOT_FOUND);
    const user = await this.userRepository.findById(dto.userId);
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new NotFoundException(AdminErrorMessage.USER_NOT_FOUND);
    }

    await this.dataSource.transaction(async (manager) => {
      const existing = await this.repository.lockByUid(manager, cardUid);
      if (existing?.isActive && existing.userId !== user.id) {
        const owner = await this.userRepository.findById(existing.userId);
        if (owner) {
          // Chặn hẳn gán đè - phải thu hồi thẻ ở chủ cũ trước
          throw new ConflictException({
            message: AdminErrorMessage.CARD_OWNED,
            data: {
              errorCode: AdminErrorMessage.CARD_OWNED,
              currentOwner: toRfidOwner(owner),
            },
          });
        }
      }
      if (existing?.isActive && existing.userId === user.id) return;

      const card = existing ?? Object.assign(new RfidCard(), { cardUid });
      card.userId = user.id;
      card.isActive = true;
      // UID tái sử dụng không được mang trạng thái khoá/mất của chủ cũ
      card.lockedAt = null;
      card.lostAt = null;
      card.issuedAt = new Date();
      await this.repository.saveCard(manager, card);
      await this.repository.addHistory(manager, {
        cardUid,
        userId: user.id,
        action: RfidCardAction.ASSIGN,
        actorId: actor.userId,
      });
    });

    void this.audit.log(
      actor,
      `gán thẻ RFID ${cardUid} cho tài khoản #${user.id}`,
    );
    return {
      cardUid,
      userId: user.id,
      isActive: true,
      assignedUserFullName: user.fullName,
      assignedUserEmail: user.email,
    };
  }

  async revoke(
    rawUid: string,
    actor: RequestUser,
    note?: string,
  ): Promise<{ status: string }> {
    const cardUid = normalizeUid(rawUid);
    await this.dataSource.transaction(async (manager) => {
      const card = await this.repository.lockByUid(manager, cardUid);
      if (!card || !card.isActive)
        throw new NotFoundException(AdminErrorMessage.CARD_NOT_FOUND);
      card.isActive = false;
      await this.repository.saveCard(manager, card);
      await this.repository.addHistory(manager, {
        cardUid,
        userId: card.userId,
        action: RfidCardAction.REVOKE,
        actorId: actor.userId,
        note,
      });
    });
    void this.audit.log(actor, `thu hồi thẻ RFID ${cardUid}`);
    return { status: 'revoked' };
  }

  async history(
    cardUid: string | undefined,
    query: AdminPageQueryDto,
  ): Promise<Paginated<RfidHistoryItemDto>> {
    const [rows, total] = await this.repository.findHistory(
      cardUid ? normalizeUid(cardUid) : undefined,
      query.page,
      query.limit,
    );
    return {
      items: rows.map(toRfidHistoryItem),
      total,
      page: query.page,
      limit: query.limit,
    };
  }
}
