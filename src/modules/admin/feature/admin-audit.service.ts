import { Injectable } from '@nestjs/common';
import { SystemService } from '../../system/feature/system/system.service';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { ADMIN_AUDIT_CONTEXT } from '../util/admin.constants';

// Mọi thao tác ghi của màn quản trị đều qua đây -> màn "Nhật ký hệ thống" biết ai làm gì lúc nào
@Injectable()
export class AdminAuditService {
  constructor(private readonly systemService: SystemService) {}

  log(actor: RequestUser, action: string): Promise<void> {
    return this.systemService.record({
      context: ADMIN_AUDIT_CONTEXT,
      userId: actor.userId,
      message: `${actor.role} #${actor.userId} ${action}`,
    });
  }
}
