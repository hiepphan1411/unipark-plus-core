import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AdminRfidService } from './admin-rfid.service';
import {
  AssignRfidCardDto,
  ListRfidCardsQueryDto,
  RfidAssignResultDto,
  RfidCardItemDto,
  RfidCardLookupDto,
  RfidHistoryItemDto,
} from '../dto/admin-rfid.dto';
import { AdminPageQueryDto, type Paginated } from '../dto/admin-common.dto';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { UserRole } from '../../auth/util/auth.constants';

// Bảo vệ trực bãi cũng gán/thu hồi thẻ nên mở cho cả SECURITY
@ApiTags('Admin - RFID cards')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN, UserRole.SECURITY)
@Controller('admin/rfid-cards')
export class AdminRfidController {
  constructor(private readonly rfidService: AdminRfidService) {}

  @Get()
  @ApiOperation({
    summary: 'Danh sách thẻ RFID',
    description: 'Tìm theo UID/chủ thẻ, lọc đang dùng/đã thu hồi.',
  })
  @ApiOkResponse({ type: [RfidCardItemDto] })
  list(
    @Query() query: ListRfidCardsQueryDto,
  ): Promise<Paginated<RfidCardItemDto>> {
    return this.rfidService.list(query);
  }

  @Get('history')
  @ApiOperation({
    summary: 'Lịch sử gán/thu hồi toàn bộ thẻ',
    description: 'Mới nhất trước, kèm người thao tác.',
  })
  @ApiOkResponse({ type: [RfidHistoryItemDto] })
  allHistory(
    @Query() query: AdminPageQueryDto,
  ): Promise<Paginated<RfidHistoryItemDto>> {
    return this.rfidService.history(undefined, query);
  }

  @Post('assign')
  @ApiOperation({
    summary: 'Gán thẻ cho tài khoản',
    description:
      'Thẻ đang thuộc người khác -> 409 CARD_ALREADY_OWNED kèm data.currentOwner (không gán đè). Ghi lịch sử + nhật ký.',
  })
  @ApiCreatedResponse({ type: RfidAssignResultDto })
  @ApiConflictResponse({ description: 'Thẻ đang được gán cho tài khoản khác.' })
  assign(
    @Body() dto: AssignRfidCardDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<RfidAssignResultDto> {
    return this.rfidService.assign(dto, actor);
  }

  @Get(':cardUid')
  @ApiOperation({
    summary: 'Tra cứu 1 thẻ theo UID',
    description: 'owner = null nghĩa là thẻ tự do.',
  })
  @ApiOkResponse({ type: RfidCardLookupDto })
  lookup(@Param('cardUid') cardUid: string): Promise<RfidCardLookupDto> {
    return this.rfidService.lookup(cardUid);
  }

  @Get(':cardUid/history')
  @ApiOperation({ summary: 'Lịch sử gán/thu hồi của 1 thẻ' })
  @ApiOkResponse({ type: [RfidHistoryItemDto] })
  cardHistory(
    @Param('cardUid') cardUid: string,
    @Query() query: AdminPageQueryDto,
  ): Promise<Paginated<RfidHistoryItemDto>> {
    return this.rfidService.history(cardUid, query);
  }

  @Delete(':cardUid')
  @ApiOperation({
    summary: 'Thu hồi thẻ',
    description:
      'Vô hiệu hoá thẻ, UID có thể gán lại cho người khác. Ghi lịch sử + nhật ký.',
  })
  @ApiOkResponse({ description: '{ status: "revoked" }' })
  revoke(
    @Param('cardUid') cardUid: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<{ status: string }> {
    return this.rfidService.revoke(cardUid, actor);
  }
}
