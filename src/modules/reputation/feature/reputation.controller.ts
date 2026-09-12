import { Controller, Get } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ReputationService } from './reputation.service';
import { ReputationEntryResponseDto } from '../dto/reputation-entry-response.dto';
import { Public } from '../../../common/decorators/public.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

@ApiTags('Reputation')
@Controller('reputation')
export class ReputationController {
  constructor(private readonly reputationService: ReputationService) {}

  @Public()
  @Get('ping')
  @ApiOperation({
    summary: 'Ping ReputationModule',
    description: '{ status: "ok", module: "reputation" } - xác nhận routing hoạt động.',
  })
  @ApiOkResponse({ description: 'Module đang hoạt động.' })
  ping(): { status: string; module: string } {
    return this.reputationService.ping();
  }

  @ApiBearerAuth('access-token')
  @Get('me')
  @ApiOperation({
    summary: 'Nhật ký uy tín của tôi',
    description:
      'Danh sách sự kiện cộng/trừ điểm uy tín của người đang đăng nhập, mới nhất lên đầu. ' +
      'Điểm tổng hiện tại lấy ở GET /auth/me (reputationPoint).',
  })
  @ApiOkResponse({
    description: 'Nhật ký sự kiện uy tín.',
    type: [ReputationEntryResponseDto],
  })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập.' })
  getMyLedger(@CurrentUser() user: RequestUser) {
    return this.reputationService.getMyLedger(user.userId);
  }
}
