import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { GuestService } from './guest.service';
import { Public } from '../../../common/decorators/public.decorator';

@ApiTags('Guest')
@Controller('guest')
export class GuestController {
  constructor(private readonly guestService: GuestService) {}

  @Public()
  @Get('ping')
  @ApiOperation({
    summary: 'Ping GuestModule',
    description:
      'Stub - chưa triển khai nghiệp vụ, chỉ dùng xác nhận routing hoạt động. ' +
      '{ status: "ok", module: "guest" }.',
  })
  @ApiOkResponse({ description: 'Module đang hoạt động.' })
  ping(): { status: string; module: string } {
    return this.guestService.ping();
  }
}
