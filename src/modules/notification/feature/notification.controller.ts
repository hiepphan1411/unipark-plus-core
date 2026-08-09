import { Controller, Get } from '@nestjs/common';
import { NotificationService } from './notification.service';

@Controller('notification')
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @Get('ping')
  ping(): { status: string; module: string } {
    return this.notificationService.ping();
  }
}
