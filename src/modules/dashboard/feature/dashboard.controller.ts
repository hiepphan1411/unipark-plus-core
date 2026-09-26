import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { DashboardService } from './dashboard.service';
import { DashboardQueryDto } from '../dto/dashboard-query.dto';
import { AdminDashboardResponseDto } from '../dto/admin-dashboard-response.dto';
import { GuardDashboardResponseDto } from '../dto/guard-dashboard-response.dto';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UserRole } from '../../auth/util/auth.constants';

@ApiTags('Dashboard')
@ApiBearerAuth('access-token')
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Roles(UserRole.ADMIN)
  @Get('admin')
  @ApiOperation({
    summary: 'Dashboard Admin',
    description:
      'Kỳ = N ngày gần nhất (days) hoặc khoảng tùy chỉnh from/to (tối đa 366 ngày). KPI kỳ này so với kỳ trước cùng độ dài, doanh thu/lượt ra vào/vi phạm theo ngày, phân bố ' +
      'điểm uy tín và người dùng điểm thấp. Gom theo giờ Việt Nam. Chỉ đọc.',
  })
  @ApiOkResponse({ type: AdminDashboardResponseDto })
  @ApiForbiddenResponse({ description: 'Chỉ Admin.' })
  getAdminStats(
    @Query() query: DashboardQueryDto,
  ): Promise<AdminDashboardResponseDto> {
    return this.dashboardService.getAdminStats(query);
  }

  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @Get('guard')
  @ApiOperation({
    summary: 'Dashboard Bảo vệ',
    description:
      'Xe trong bãi, lượt ra/vào hôm nay theo giờ, lượt gửi gần nhất và vi phạm chờ xác nhận. Chỉ đọc.',
  })
  @ApiOkResponse({ type: GuardDashboardResponseDto })
  @ApiForbiddenResponse({ description: 'Chỉ Bảo vệ/Admin.' })
  getGuardStats(): Promise<GuardDashboardResponseDto> {
    return this.dashboardService.getGuardStats();
  }
}
