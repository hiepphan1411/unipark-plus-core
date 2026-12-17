import { Controller, Get } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UserRole } from '../../auth/util/auth.constants';
import { SystemHealthDto } from '../dto/system-health.dto';
import { SystemHealthService } from './system-health.service';

@ApiTags('Monitoring')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN)
@Controller('monitoring')
export class SystemHealthController {
  constructor(private readonly healthService: SystemHealthService) {}

  @Get('health')
  @ApiOperation({
    summary: 'Tình trạng chi tiết của máy chủ',
    description:
      'Kiểm tra ngay PostgreSQL, Redis, MQTT, bộ điều khiển cổng, dịch vụ AI, ổ đĩa, RAM/CPU, bản ' +
      'sao lưu đêm; kèm các lần đổi trạng thái gần nhất (system_logs, context SystemHealth). Chỉ ' +
      'đọc - cảnh báo cho admin do cron mỗi phút gửi, không gửi từ endpoint này.',
  })
  @ApiOkResponse({ type: SystemHealthDto })
  getHealth(): Promise<SystemHealthDto> {
    return this.healthService.check(false);
  }
}
