import {
  Body,
  Controller,
  Delete,
  Get,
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
import {
  CreateShiftDto,
  ListShiftsQueryDto,
  ShiftDto,
  UpdateShiftDto,
} from '../dto/admin-shifts.dto';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { UserRole } from '../../auth/util/auth.constants';

@ApiTags('Admin - Guard shifts')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN)
@Controller('admin/shifts')
export class AdminShiftsController {
  constructor(private readonly shiftsService: AdminShiftsService) {}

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
