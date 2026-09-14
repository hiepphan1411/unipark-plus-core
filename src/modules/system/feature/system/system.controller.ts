import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SystemService } from './system.service';
import { Roles } from '../../../../common/decorators/roles.decorator';
import { UserRole } from '../../../auth/util/auth.constants';

@ApiTags('System')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN)
@Controller('system')
export class SystemController {
  constructor(private readonly systemService: SystemService) {}

  @Get('logs')
  @ApiOperation({ summary: 'Lấy danh sách system logs' })
  getLogs() {
    return this.systemService.getLogs();
  }

  @Get('reports/export')
  @ApiOperation({ summary: 'Xuất báo cáo hệ thống' })
  exportReports() {
    return this.systemService.getExportUrl();
  }
}
