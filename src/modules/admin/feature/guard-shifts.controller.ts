import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AdminShiftsService } from './admin-shifts.service';
import { GuardLeaveService } from './guard-leave.service';
import {
  GuardShiftStatusDto,
  ListShiftsQueryDto,
  ShiftDto,
} from '../dto/admin-shifts.dto';
import { CreateGuardLeaveDto, GuardLeaveDto } from '../dto/guard-leave.dto';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { UserRole } from '../../auth/util/auth.constants';

@ApiTags('Guard shifts')
@ApiBearerAuth('access-token')
@Roles(UserRole.SECURITY)
@Controller('guard/shifts')
export class GuardShiftsController {
  constructor(
    private readonly shiftsService: AdminShiftsService,
    private readonly leaveService: GuardLeaveService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Lịch trực của bảo vệ đang đăng nhập',
    description:
      'Tối đa 62 ngày. Luôn lọc theo chính tài khoản đang đăng nhập, guardId gửi lên bị bỏ qua.',
  })
  @ApiOkResponse({ type: [ShiftDto] })
  list(
    @Query() query: ListShiftsQueryDto,
    @CurrentUser() user: RequestUser,
  ): Promise<ShiftDto[]> {
    return this.shiftsService.list({ ...query, guardId: user.userId });
  }

  @Get('status')
  @ApiOperation({
    summary: 'Trạng thái ca trực của bảo vệ đang đăng nhập',
    description:
      'Theo giờ VN, tính cả ca đêm từ hôm qua và 30 phút trước giờ vào ca. Trả thêm ca kế tiếp trong 30 ngày tới.',
  })
  @ApiOkResponse({ type: GuardShiftStatusDto })
  status(@CurrentUser() user: RequestUser): Promise<GuardShiftStatusDto> {
    return this.shiftsService.statusOf(user.userId);
  }

  @Get('leaves')
  @ApiOperation({ summary: 'Đơn xin nghỉ của tôi, mới nhất trước' })
  @ApiOkResponse({ type: [GuardLeaveDto] })
  listLeaves(@CurrentUser() user: RequestUser): Promise<GuardLeaveDto[]> {
    return this.leaveService.listMine(user.userId);
  }

  @Post('leaves')
  @ApiOperation({
    summary: 'Gửi đơn xin nghỉ',
    description:
      'Từ hôm nay trở đi, tối đa 14 ngày. Gửi thông báo cho Admin. Trùng đơn đang chờ hoặc đã duyệt -> 409.',
  })
  @ApiCreatedResponse({ type: GuardLeaveDto })
  @ApiConflictResponse({ description: 'Trùng đơn khác.' })
  createLeave(
    @Body() dto: CreateGuardLeaveDto,
    @CurrentUser() user: RequestUser,
  ): Promise<GuardLeaveDto> {
    return this.leaveService.create(user.userId, dto);
  }

  @Delete('leaves/:id')
  @ApiOperation({
    summary: 'Hủy đơn xin nghỉ đang chờ duyệt',
    description: 'Đơn đã xử lý -> 409. Đơn đã duyệt do Admin thu hồi.',
  })
  @ApiOkResponse({ type: GuardLeaveDto })
  @ApiConflictResponse({ description: 'Đơn không còn ở trạng thái chờ.' })
  cancelLeave(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: RequestUser,
  ): Promise<GuardLeaveDto> {
    return this.leaveService.cancelMine(user.userId, id);
  }
}
