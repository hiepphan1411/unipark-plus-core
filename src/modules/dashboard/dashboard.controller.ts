import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DashboardService } from './dashboard.service';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '../auth/util/auth.constants';
import { AuthGuard } from '@nestjs/passport';

@ApiTags('Dashboard')
@ApiBearerAuth('access-token')
@UseGuards(AuthGuard('jwt'))
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Roles(UserRole.ADMIN)
  @Get('admin')
  @ApiOperation({ summary: 'Lấy dữ liệu thống kê cho Admin Dashboard' })
  getAdminStats() {
    return this.dashboardService.getAdminStats();
  }

  @Roles(UserRole.SECURITY)
  @Get('guard')
  @ApiOperation({ summary: 'Lấy dữ liệu thống kê cho Guard Dashboard' })
  getGuardStats() {
    return this.dashboardService.getGuardStats();
  }
}
