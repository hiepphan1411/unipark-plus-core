import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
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
import { AdminShiftSchedulerService } from './admin-shift-scheduler.service';
import { GuardLeaveService } from './guard-leave.service';
import {
  GuardLeaveDto,
  GuardLeavePendingCountDto,
  GuardLeaveReviewResultDto,
  ListGuardLeavesQueryDto,
  ReviewGuardLeaveDto,
} from '../dto/guard-leave.dto';
import {
  CreateShiftDto,
  ListShiftsQueryDto,
  MoveShiftsDto,
  ShiftDto,
  UpdateShiftDto,
} from '../dto/admin-shifts.dto';
import {
  AutoScheduleApplyDto,
  AutoScheduleApplyResultDto,
  AutoSchedulePreviewDto,
  AutoScheduleResultDto,
} from '../dto/admin-shift-scheduler.dto';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { UserRole } from '../../auth/util/auth.constants';

@ApiTags('Admin - Guard shifts')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN)
@Controller('admin/shifts')
export class AdminShiftsController {
  constructor(
    private readonly shiftsService: AdminShiftsService,
    private readonly schedulerService: AdminShiftSchedulerService,
    private readonly leaveService: GuardLeaveService,
  ) {}

  @Get('leaves')
  @ApiOperation({
    summary: 'Danh sách đơn xin nghỉ của bảo vệ',
    description:
      'Lọc theo trạng thái, bảo vệ và khoảng ngày. Đơn đang chờ kèm số ca sẽ bị gỡ khi duyệt.',
  })
  @ApiOkResponse({ type: [GuardLeaveDto] })
  listLeaves(
    @Query() query: ListGuardLeavesQueryDto,
  ): Promise<GuardLeaveDto[]> {
    return this.leaveService.list(query);
  }

  @Get('leaves/pending-count')
  @ApiOperation({ summary: 'Số đơn xin nghỉ đang chờ duyệt' })
  @ApiOkResponse({ type: GuardLeavePendingCountDto })
  pendingLeaveCount(): Promise<GuardLeavePendingCountDto> {
    return this.leaveService.pendingCount();
  }

  @Patch('leaves/:id/review')
  @ApiOperation({
    summary: 'Duyệt, từ chối hoặc thu hồi đơn xin nghỉ',
    description:
      'Duyệt sẽ gỡ các ca chưa bắt đầu của bảo vệ trong thời gian nghỉ, cùng một giao dịch. Ghi nhật ký quản trị và gửi thông báo cho bảo vệ. Đơn đã xử lý -> 409.',
  })
  @ApiOkResponse({ type: GuardLeaveReviewResultDto })
  @ApiConflictResponse({ description: 'Đơn đã được xử lý trước đó.' })
  reviewLeave(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewGuardLeaveDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<GuardLeaveReviewResultDto> {
    return this.leaveService.review(id, dto, actor);
  }

  @Post('auto/preview')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Chạy tối ưu xếp ca tự động',
    description:
      'Giải bằng tham lam + Simulated Annealing theo mẫu ca, bảo vệ, ngày nghỉ và ràng buộc giờ nghỉ. fairShare = true thì bỏ trần giờ tuần và ngày liên tiếp để chia đều ca khi thiếu người. Chỉ tính toán, chưa ghi lịch.',
  })
  @ApiOkResponse({ type: AutoScheduleResultDto })
  previewAutoSchedule(
    @Body() dto: AutoSchedulePreviewDto,
  ): Promise<AutoScheduleResultDto> {
    return this.schedulerService.preview(dto);
  }

  @Post('auto/apply')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Áp dụng phương án xếp ca tự động',
    description:
      'Ghi các ca trong một giao dịch, ghi nhật ký quản trị. replaceExisting = true thì xóa các ca thường chưa bắt đầu trong kỳ. Lịch đã đổi và trùng giờ -> 409.',
  })
  @ApiOkResponse({ type: AutoScheduleApplyResultDto })
  @ApiConflictResponse({ description: 'Trùng giờ với ca vừa được thêm.' })
  applyAutoSchedule(
    @Body() dto: AutoScheduleApplyDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AutoScheduleApplyResultDto> {
    return this.schedulerService.apply(dto, actor);
  }

  @Get()
  @ApiOperation({
    summary: 'Lịch trực trong khoảng ngày',
    description: 'Tối đa 62 ngày (đủ cho xem theo tháng), lọc theo bảo vệ.',
  })
  @ApiOkResponse({ type: [ShiftDto] })
  list(@Query() query: ListShiftsQueryDto): Promise<ShiftDto[]> {
    return this.shiftsService.list(query);
  }

  @Post()
  @ApiOperation({
    summary: 'Xếp ca trực',
    description:
      'Ca thường hoặc đột xuất; repeatWeeklyUntil để lặp hằng tuần. Trùng giờ với ca khác của cùng bảo vệ -> 409.',
  })
  @ApiCreatedResponse({ type: [ShiftDto] })
  @ApiConflictResponse({ description: 'Trùng giờ.' })
  create(
    @Body() dto: CreateShiftDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<ShiftDto[]> {
    return this.shiftsService.create(dto, actor);
  }

  @Post('moves')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Lưu các ca vừa kéo thả',
    description:
      'Đổi bảo vệ và ngày của nhiều ca trong một giao dịch, xét trùng giờ theo trạng thái cuối. Ca đã bắt đầu -> 400. Trùng giờ hoặc vào ngày nghỉ đã duyệt -> 409, không ca nào được đổi. Ghi nhật ký quản trị và gửi thông báo cho bảo vệ liên quan.',
  })
  @ApiOkResponse({ type: [ShiftDto] })
  @ApiConflictResponse({ description: 'Trùng giờ hoặc ngày nghỉ đã duyệt.' })
  move(
    @Body() dto: MoveShiftsDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<ShiftDto[]> {
    return this.shiftsService.move(dto, actor);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Sửa ca trực' })
  @ApiOkResponse({ type: ShiftDto })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateShiftDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<ShiftDto> {
    return this.shiftsService.update(id, dto, actor);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Xóa ca trực' })
  @ApiOkResponse({ description: '{ status: "deleted" }' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<{ status: string }> {
    return this.shiftsService.remove(id, actor);
  }
}
