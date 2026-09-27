import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AdminReportsService } from './admin-reports.service';
import { ReportQueryDto, ReportResponseDto } from '../dto/admin-reports.dto';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UserRole } from '../../auth/util/auth.constants';

@ApiTags('Admin - Reports')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN)
@Controller('admin/reports')
export class AdminReportsController {
  constructor(private readonly reportsService: AdminReportsService) {}

  @Get()
  @ApiOperation({
    summary: 'Báo cáo thống kê',
    description:
      'Doanh thu theo ngày/tuần/tháng (phí gửi xe, gói, nạp tiền), vi phạm theo loại, lưu lượng vào/ra theo giờ và số tổng. Tối đa 366 ngày, giờ VN.',
  })
  @ApiOkResponse({ type: ReportResponseDto })
  build(@Query() query: ReportQueryDto): Promise<ReportResponseDto> {
    return this.reportsService.build(query);
  }
}
