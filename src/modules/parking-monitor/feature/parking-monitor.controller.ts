import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UserRole } from '../../auth/util/auth.constants';
import { PaginationQueryDto } from '../../reputation/dto/reputation-query.dto';
import {
  ParkingStatsDto,
  ParkingViolationDetailDto,
  ParkingViolationDto,
  ParkingViolationListDto,
  RecheckResultDto,
  ReviewViolationDto,
  StatsQueryDto,
  ViolationQueryDto,
} from '../dto/parking-violation.dto';
import { ZoneSnapshotDto } from '../dto/zone-snapshot.dto';
import { ParkingViolationService } from './parking-violation.service';

@ApiTags('Parking Monitor - Giám sát & vi phạm')
@ApiBearerAuth('access-token')
@Controller('parking-monitor')
export class ParkingMonitorController {
  constructor(private readonly service: ParkingViolationService) {}

  // ------------------------------------------------------------------ bảo vệ / admin

  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @Get('matrix')
  @ApiOperation({
    summary: 'Ma trận ô của các vùng đang giám sát',
    description:
      'Trạng thái từng ô (trống/đúng/đang theo dõi/đang cảnh báo/đã trừ), không kèm ảnh. Realtime qua WS /ws/parking-monitor.',
  })
  @ApiQuery({ name: 'areaId', required: false })
  @ApiOkResponse({ type: [ZoneSnapshotDto] })
  matrix(@Query('areaId') areaId?: string): Promise<ZoneSnapshotDto[]> {
    return this.service.matrix(areaId || undefined);
  }

  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @Get('zones/:id/snapshot')
  @ApiOperation({
    summary: 'Lần phân tích gần nhất của 1 vùng',
    description: 'Kèm ảnh camera có vẽ kết quả và ảnh nhìn từ trên xuống.',
  })
  @ApiOkResponse({ type: ZoneSnapshotDto })
  zoneSnapshot(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ZoneSnapshotDto> {
    return this.service.zoneSnapshot(id);
  }

  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @Get('violations')
  @ApiOperation({
    summary: 'Danh sách vi phạm đậu xe',
    description:
      'Mới nhất trước; lọc theo trạng thái, vùng, nhà xe, khoảng thời gian.',
  })
  @ApiOkResponse({ type: ParkingViolationListDto })
  list(@Query() query: ViolationQueryDto): Promise<ParkingViolationListDto> {
    return this.service.list(query);
  }

  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @Get('violations/:id')
  @ApiOperation({
    summary: 'Chi tiết vi phạm',
    description: 'Kèm ảnh minh chứng, ảnh biển số và top 5 ứng viên chủ xe.',
  })
  @ApiOkResponse({ type: ParkingViolationDetailDto })
  detail(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ParkingViolationDetailDto> {
    return this.service.detail(id);
  }

  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @Patch('violations/:id/review')
  @ApiOperation({
    summary: 'Bảo vệ xác định chủ xe / bỏ qua',
    description:
      'ASSIGN: gán phiên gửi xe/người dùng. Nếu đã quá hạn mà vẫn đậu sai thì trừ điểm ngay (ghi người xử lý), ' +
      'ngược lại gửi cảnh báo và cho thêm thời gian chỉnh. DISMISS: đóng vi phạm, không trừ điểm.',
  })
  @ApiOkResponse({ type: ParkingViolationDto })
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewViolationDto,
    @CurrentUser() user: RequestUser,
  ): Promise<ParkingViolationDto> {
    return this.service.review(id, dto, user);
  }

  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @Get('stats')
  @ApiOperation({
    summary: 'Thống kê vi phạm',
    description:
      'Đếm theo trạng thái, tỉ lệ tự chỉnh lại, heatmap vùng × giờ (mặc định 7 ngày).',
  })
  @ApiOkResponse({ type: ParkingStatsDto })
  stats(@Query() query: StatsQueryDto): Promise<ParkingStatsDto> {
    return this.service.stats(query);
  }

  // ------------------------------------------------------------------ SV/GV

  @Roles(UserRole.STUDENT, UserRole.LECTURER)
  @Get('me/violations/open')
  @ApiOperation({
    summary: 'Cảnh báo đậu xe đang mở của tôi',
    description: 'Các vi phạm đang đếm ngược thời gian ân hạn.',
  })
  @ApiOkResponse({ type: [ParkingViolationDto] })
  myOpen(@CurrentUser() user: RequestUser): Promise<ParkingViolationDto[]> {
    return this.service.listMineOpen(user.userId);
  }

  @Roles(UserRole.STUDENT, UserRole.LECTURER)
  @Get('me/violations')
  @ApiOperation({
    summary: 'Lịch sử đậu xe sai vị trí của tôi',
    description: 'Mới nhất trước, có phân trang.',
  })
  @ApiOkResponse({ type: ParkingViolationListDto })
  mine(
    @CurrentUser() user: RequestUser,
    @Query() query: PaginationQueryDto,
  ): Promise<ParkingViolationListDto> {
    return this.service.listMine(user.userId, query.page, query.limit);
  }

  @Roles(UserRole.STUDENT, UserRole.LECTURER)
  @Get('me/violations/:id')
  @ApiOperation({
    summary: 'Chi tiết cảnh báo của tôi',
    description: 'Kèm ảnh minh chứng (đã làm mờ mặt người).',
  })
  @ApiOkResponse({ type: ParkingViolationDetailDto })
  mineDetail(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ParkingViolationDetailDto> {
    return this.service.mineDetail(user.userId, id);
  }

  @Roles(UserRole.STUDENT, UserRole.LECTURER)
  @Post('me/violations/:id/recheck')
  @ApiOperation({
    summary: 'Tôi đã chỉnh lại xe',
    description:
      'Chụp kiểm tra ngay vài lần liền nhau; đúng vị trí đủ số lần thì đóng cảnh báo, không trừ điểm. ' +
      'Tối đa 1 lần/30 giây cho mỗi cảnh báo.',
  })
  @ApiOkResponse({ type: RecheckResultDto })
  @ApiTooManyRequestsResponse({
    description: 'Vừa kiểm tra xong, thử lại sau.',
  })
  recheck(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<RecheckResultDto> {
    return this.service.recheck(user.userId, id);
  }
}
