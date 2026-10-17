import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { RfidCardIssuanceService } from './rfid-card-issuance.service';
import {
  AdminRfidCardRequestDto,
  IssueRfidCardRequestDto,
  ListRfidCardRequestsQueryDto,
  RejectRfidCardRequestDto,
} from '../dto/rfid-card-issuance.dto';
import type { Paginated } from '../../admin/dto/admin-common.dto';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UserRole } from '../../auth/util/auth.constants';

// Bảo vệ trực bãi phát thẻ tận tay nên được duyệt/cấp như quản trị (giống "Gán thẻ")
@ApiTags('Admin - RFID card requests')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN, UserRole.SECURITY)
@Controller('admin/rfid-card-requests')
export class AdminRfidCardRequestController {
  constructor(private readonly service: RfidCardIssuanceService) {}

  @Get()
  @ApiOperation({
    summary: 'Danh sách yêu cầu cấp thẻ',
    description:
      'Lọc theo đợt/trạng thái, tìm theo tên, email, MSSV hoặc UID đã cấp. Chờ duyệt lên đầu, ai đăng ký trước xếp trước.',
  })
  @ApiOkResponse({ type: [AdminRfidCardRequestDto] })
  list(
    @Query() query: ListRfidCardRequestsQueryDto,
  ): Promise<Paginated<AdminRfidCardRequestDto>> {
    return this.service.listRequests(query);
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Duyệt yêu cầu',
    description:
      'PENDING -> APPROVED (đang in thẻ, chờ nhận). Gửi thông báo kèm nơi nhận thẻ của đợt + nhật ký hệ thống.',
  })
  @ApiOkResponse({ type: AdminRfidCardRequestDto })
  @ApiConflictResponse({ description: 'Yêu cầu không còn chờ duyệt.' })
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<AdminRfidCardRequestDto> {
    return this.service.approve(id, actor);
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Từ chối yêu cầu',
    description:
      'PENDING/APPROVED -> REJECTED, trả suất cho đợt. Gửi thông báo kèm lý do + nhật ký hệ thống.',
  })
  @ApiOkResponse({ type: AdminRfidCardRequestDto })
  @ApiConflictResponse({ description: 'Yêu cầu đã xử lý xong.' })
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectRfidCardRequestDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AdminRfidCardRequestDto> {
    return this.service.reject(id, dto, actor);
  }

  @Post(':id/issue')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cấp thẻ cho yêu cầu',
    description:
      'Gắn UID thẻ thật cho tài khoản (vô hiệu thẻ cũ còn lại nếu có), yêu cầu -> ISSUED. UID đang ' +
      'thuộc người khác -> 409 CARD_ALREADY_OWNED kèm data.currentOwner. Ghi lịch sử thẻ (ASSIGN), ' +
      'gửi thông báo cho chủ thẻ + nhật ký hệ thống.',
  })
  @ApiOkResponse({ type: AdminRfidCardRequestDto })
  @ApiConflictResponse({
    description: 'Yêu cầu đã xử lý xong, hoặc UID đang thuộc tài khoản khác.',
  })
  issue(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: IssueRfidCardRequestDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AdminRfidCardRequestDto> {
    return this.service.issue(id, dto, actor);
  }
}
