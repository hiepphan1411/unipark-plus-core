import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ReputationService } from './reputation.service';
import { InternalApiKeyGuard } from './internal-api-key.guard';
import { ViolationWebhookDto } from '../dto/violation-webhook.dto';
import {
  ListReputationEventsQueryDto,
  PaginationQueryDto,
} from '../dto/reputation-query.dto';
import {
  AdminReputationEventListResponseDto,
  ReputationEventListResponseDto,
} from '../dto/reputation-event-response.dto';
import {
  AdminUserScoreResponseDto,
  ReputationSummaryResponseDto,
} from '../dto/reputation-summary-response.dto';
import { Public } from '../../../common/decorators/public.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UserRole } from '../../auth/util/auth.constants';

@ApiTags('Reputation')
@Controller('reputation')
export class ReputationController {
  constructor(private readonly reputationService: ReputationService) {}

  @Public()
  @Get('ping')
  @ApiOperation({
    summary: 'Ping ReputationModule',
    description:
      '{ status: "ok", module: "reputation" } - xác nhận routing hoạt động.',
  })
  @ApiOkResponse({ description: 'Module đang hoạt động.' })
  ping(): { status: string; module: string } {
    return this.reputationService.ping();
  }

  @Public()
  @UseGuards(InternalApiKeyGuard)
  @Post('violation-webhook')
  @ApiOperation({
    summary: 'Webhook nhận vi phạm từ AI Service',
    description:
      'Không dùng JWT - xác thực bằng header X-Internal-Key. Map violationLevel 1/2/3 sang ' +
      'VIOLATION_MINOR/MODERATE/SEVERE, trừ điểm (khóa dòng user), tạo phiếu PENDING cho bảo vệ ' +
      'duyệt, phát WebSocket violation.new tới Web Admin và gửi thông báo cho người vi phạm.',
  })
  @ApiHeader({
    name: 'X-Internal-Key',
    description: 'INTERNAL_API_KEY',
    required: true,
  })
  @ApiCreatedResponse({ description: 'Đã ghi nhận vi phạm.' })
  @ApiUnauthorizedResponse({ description: 'Thiếu hoặc sai X-Internal-Key.' })
  handleViolationWebhook(
    @Body() dto: ViolationWebhookDto,
  ): Promise<{ eventId: string; complaintId: string }> {
    return this.reputationService.handleViolationWebhook(dto);
  }

  @ApiBearerAuth('access-token')
  @Roles(UserRole.STUDENT, UserRole.LECTURER)
  @Get('me')
  @ApiOperation({
    summary: 'Điểm uy tín + tóm tắt của tôi',
    description:
      'Điểm hiện tại, nhãn tình trạng (Xuất sắc ≥ 90 / Tốt ≥ 70 / Cần cải thiện ≥ 50 / Cảnh báo) ' +
      'và số vi phạm theo từng mức trong 30 ngày gần nhất.',
  })
  @ApiOkResponse({ type: ReputationSummaryResponseDto })
  @ApiForbiddenResponse({ description: 'Chỉ dành cho SV/GV.' })
  getMySummary(
    @CurrentUser() user: RequestUser,
  ): Promise<ReputationSummaryResponseDto> {
    return this.reputationService.getMySummary(user.userId);
  }

  @ApiBearerAuth('access-token')
  @Roles(UserRole.STUDENT, UserRole.LECTURER)
  @Get('me/history')
  @ApiOperation({
    summary: 'Lịch sử uy tín của tôi',
    description:
      'Sự kiện cộng/trừ điểm mới nhất trước, có phân trang. Không trả cameraId/nguoiXuLy.',
  })
  @ApiOkResponse({ type: ReputationEventListResponseDto })
  getMyHistory(
    @CurrentUser() user: RequestUser,
    @Query() query: PaginationQueryDto,
  ): Promise<ReputationEventListResponseDto> {
    return this.reputationService.getMyHistory(user.userId, query);
  }

  @ApiBearerAuth('access-token')
  @Roles(UserRole.ADMIN)
  @Get('admin/events')
  @ApiOperation({
    summary: 'Sổ uy tín toàn hệ thống',
    description:
      'Chỉ đọc - lọc theo userId/loaiSuKien/khoảng thời gian, phân trang. Sổ là append-only, ' +
      'không có endpoint sửa/xóa.',
  })
  @ApiOkResponse({ type: AdminReputationEventListResponseDto })
  @ApiForbiddenResponse({ description: 'Chỉ Admin.' })
  listAllEvents(
    @Query() query: ListReputationEventsQueryDto,
  ): Promise<AdminReputationEventListResponseDto> {
    return this.reputationService.listAllEvents(query);
  }

  @ApiBearerAuth('access-token')
  @Roles(UserRole.ADMIN)
  @Get('admin/users/:userId/score')
  @ApiOperation({
    summary: 'Điểm + lịch sử uy tín của 1 người dùng',
    description:
      'Tóm tắt điểm như /reputation/me kèm lịch sử chi tiết có phân trang.',
  })
  @ApiOkResponse({ type: AdminUserScoreResponseDto })
  @ApiForbiddenResponse({ description: 'Chỉ Admin.' })
  getUserScore(
    @Param('userId', ParseIntPipe) userId: number,
    @Query() query: PaginationQueryDto,
  ): Promise<AdminUserScoreResponseDto> {
    return this.reputationService.getUserScore(userId, query);
  }
}
