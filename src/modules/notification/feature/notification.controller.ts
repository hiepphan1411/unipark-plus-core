import { Controller, Get } from '@nestjs/common';
import { NotificationService } from './notification.service';
import { Public } from '../../../common/decorators/public.decorator';

@Controller('notification')
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @Public()
  @Get('ping')
  ping(): { status: string; module: string } {
    return this.notificationService.ping();
  }
}
