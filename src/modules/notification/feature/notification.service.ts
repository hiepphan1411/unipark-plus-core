import { Injectable } from '@nestjs/common';
import { NOTIFICATION_MODULE_NAME } from '../util/notification.constants';

@Injectable()
export class NotificationService {
  ping(): { status: string; module: string } {
    return { status: 'ok', module: NOTIFICATION_MODULE_NAME };
  }

  // TODO: implement push/email/SMS dispatch and delivery tracking
}
