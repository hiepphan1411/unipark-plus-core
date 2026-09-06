import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { NotificationService } from './notification.service';
import { Public } from '../../../common/decorators/public.decorator';

@ApiTags('Notification')
@Controller('notification')
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @Public()
  @Get('ping')
  @ApiOperation({
    summary: 'Ping NotificationModule',
    description:
      'Stub - chưa triển khai nghiệp vụ, chỉ dùng xác nhận routing hoạt động. ' +
      '{ status: "ok", module: "notification" }.',
  })
  @ApiOkResponse({ description: 'Module đang hoạt động.' })
  ping(): { status: string; module: string } {
    return this.notificationService.ping();
  }
}
