import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReputationService } from './reputation.service';
import { Public } from '../../../common/decorators/public.decorator';

@ApiTags('Reputation')
@Controller('reputation')
export class ReputationController {
  constructor(private readonly reputationService: ReputationService) {}

  @Public()
  @Get('ping')
  @ApiOperation({
    summary: 'Ping ReputationModule',
    description:
      'Stub - chưa triển khai nghiệp vụ, chỉ dùng xác nhận routing hoạt động. ' +
      '{ status: "ok", module: "reputation" }.',
  })
  @ApiOkResponse({ description: 'Module đang hoạt động.' })
  ping(): { status: string; module: string } {
    return this.reputationService.ping();
  }
}
