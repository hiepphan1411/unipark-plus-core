import {
  Body,
  Controller,
  Get,
  Headers,
  Ip,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UserRole } from '../../auth/util/auth.constants';
import {
  CreateMyLostVehicleReportDto,
  CreateStaffLostVehicleReportDto,
  LostVehicleNoteDto,
  LostVehicleOpenCountDto,
  LostVehicleReportDetailDto,
  LostVehicleReportDto,
  LostVehicleReportQueryDto,
  ResolveLostVehicleReportDto,
} from '../dto/lost-vehicle.dto';
import { toGateOperator } from '../util/gate-audit.mapper';
import { LostVehicleService } from './lost-vehicle.service';

const UUID_PIPE = new ParseUUIDPipe();

@ApiTags('Lost vehicle reports')
@ApiBearerAuth('access-token')
@Controller('lost-vehicle-reports')
export class LostVehicleController {
  constructor(private readonly lostVehicleService: LostVehicleService) {}

  @Post()
  @ApiOperation({
    summary: 'Chủ xe báo mất xe',
    description:
      'Chỉ báo được xe của chính mình, mỗi xe một vụ đang mở (409 nếu đã có). Xe còn phiên ' +
      'đang gửi thì GIỮ XE: mọi lượt ra (thẻ, điện thoại, bảo vệ nhập tay, nút khẩn cấp) bị ' +
      'chặn tới khi bảo vệ kết luận. Xe đã ra thì gắn lượt gần nhất làm bằng chứng. Gửi push ' +
      'cho mọi bảo vệ và admin.',
  })
  @ApiResponse({ status: 201, type: LostVehicleReportDto })
  create(
    @CurrentUser('userId') userId: number,
    @Body() dto: CreateMyLostVehicleReportDto,
  ): Promise<LostVehicleReportDto> {
    return this.lostVehicleService.createForOwner(userId, dto);
  }

  @Get('me')
  @ApiOperation({
    summary: 'Các vụ báo mất xe của tôi',
    description:
      'Gồm vụ tôi báo và vụ bảo vệ lập hộ cho xe của tôi. Dòng thời gian không có ghi chú nội ' +
      'bộ của bảo vệ.',
  })
  @ApiOkResponse({ type: LostVehicleReportDto, isArray: true })
  listMine(
    @CurrentUser('userId') userId: number,
  ): Promise<LostVehicleReportDto[]> {
    return this.lostVehicleService.listMine(userId);
  }

  @Post('me/:id/cancel')
  @ApiOperation({
    summary: 'Chủ xe huỷ báo mất (đã tìm thấy xe, báo nhầm)',
    description: 'Chỉ khi vụ còn mở. Thôi giữ xe ở cổng ra và báo cho bảo vệ.',
  })
  @ApiOkResponse({ type: LostVehicleReportDto })
  cancelMine(
    @CurrentUser('userId') userId: number,
    @Param('id', UUID_PIPE) id: string,
  ): Promise<LostVehicleReportDto> {
    return this.lostVehicleService.cancelMine(userId, id);
  }

  @Get('open-count')
  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @ApiOperation({ summary: 'Số vụ báo mất đang mở (huy hiệu trên menu web)' })
  @ApiOkResponse({ type: LostVehicleOpenCountDto })
  async openCount(): Promise<LostVehicleOpenCountDto> {
    return { open: await this.lostVehicleService.countOpen() };
  }

  @Get()
  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Danh sách báo mất xe (mới nhất trước, tối đa 200)',
  })
  @ApiOkResponse({ type: LostVehicleReportDto, isArray: true })
  list(
    @Query() query: LostVehicleReportQueryDto,
  ): Promise<LostVehicleReportDto[]> {
    return this.lostVehicleService.list(query.status);
  }

  @Post('staff')
  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Bảo vệ lập hộ báo mất xe',
    description:
      'Dùng khi khách vãng lai (không có app) hoặc chủ xe báo trực tiếp ở chốt. Biển số phải ' +
      'từng vào bãi. Cùng quy tắc giữ xe như khi chủ xe báo trên app.',
  })
  @ApiResponse({ status: 201, type: LostVehicleReportDetailDto })
  createForStaff(
    @Body() dto: CreateStaffLostVehicleReportDto,
    @CurrentUser() user: RequestUser,
    @Ip() ip: string,
    @Headers('x-forwarded-for') forwardedFor?: string,
  ): Promise<LostVehicleReportDetailDto> {
    return this.lostVehicleService.createForStaff(
      toGateOperator(user, ip, forwardedFor),
      dto,
    );
  }

  @Get(':id')
  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Hồ sơ một vụ báo mất xe',
    description:
      'Chủ xe, lượt gửi liên quan kèm ảnh vào/ra và nhật ký can thiệp cổng, 5 lượt gần nhất ' +
      'của xe, dòng thời gian đầy đủ (kể cả ghi chú nội bộ và lượt lấy xe bị chặn).',
  })
  @ApiOkResponse({ type: LostVehicleReportDetailDto })
  detail(
    @Param('id', UUID_PIPE) id: string,
  ): Promise<LostVehicleReportDetailDto> {
    return this.lostVehicleService.getDetail(id);
  }

  @Post(':id/assign')
  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Bảo vệ nhận xử lý',
    description: 'Chuyển sang Đang xác minh, ghi tên người nhận, báo chủ xe.',
  })
  @ApiOkResponse({ type: LostVehicleReportDetailDto })
  assign(
    @Param('id', UUID_PIPE) id: string,
    @CurrentUser() user: RequestUser,
    @Ip() ip: string,
    @Headers('x-forwarded-for') forwardedFor?: string,
  ): Promise<LostVehicleReportDetailDto> {
    return this.lostVehicleService.assign(
      id,
      toGateOperator(user, ip, forwardedFor),
    );
  }

  @Post(':id/notes')
  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Ghi chú quá trình xác minh',
    description:
      'Ghi chú nội bộ (đã xem camera, đã gọi chủ xe...), chủ xe không thấy.',
  })
  @ApiOkResponse({ type: LostVehicleReportDetailDto })
  addNote(
    @Param('id', UUID_PIPE) id: string,
    @Body() dto: LostVehicleNoteDto,
    @CurrentUser() user: RequestUser,
    @Ip() ip: string,
    @Headers('x-forwarded-for') forwardedFor?: string,
  ): Promise<LostVehicleReportDetailDto> {
    return this.lostVehicleService.addNote(
      id,
      toGateOperator(user, ip, forwardedFor),
      dto.note,
    );
  }

  @Post(':id/resolve')
  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Kết luận báo mất xe',
    description:
      'FOUND (bảo vệ, admin) hoặc CONFIRMED_LOST (chỉ admin, 403 với bảo vệ). Bắt buộc ghi kết ' +
      'luận. Thôi giữ xe ở cổng ra và báo cho chủ xe.',
  })
  @ApiOkResponse({ type: LostVehicleReportDetailDto })
  resolve(
    @Param('id', UUID_PIPE) id: string,
    @Body() dto: ResolveLostVehicleReportDto,
    @CurrentUser() user: RequestUser,
    @Ip() ip: string,
    @Headers('x-forwarded-for') forwardedFor?: string,
  ): Promise<LostVehicleReportDetailDto> {
    return this.lostVehicleService.resolve(
      id,
      toGateOperator(user, ip, forwardedFor),
      dto,
    );
  }
}
