import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AdminVehiclesService } from './admin-vehicles.service';
import {
  AdminVehicleItemDto,
  ListVehiclesQueryDto,
  UpdateVehicleDto,
} from '../dto/admin-vehicles.dto';
import type { Paginated } from '../dto/admin-common.dto';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { UserRole } from '../../auth/util/auth.constants';

@ApiTags('Admin - Vehicles')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN)
@Controller('admin/vehicles')
export class AdminVehiclesController {
  constructor(private readonly vehiclesService: AdminVehiclesService) {}

  @Get()
  @ApiOperation({
    summary: 'Danh sách phương tiện',
    description:
      'Tìm theo biển số (bỏ qua dấu -, .) hoặc tên/email chủ xe, lọc loại xe.',
  })
  @ApiOkResponse({ type: [AdminVehicleItemDto] })
  list(
    @Query() query: ListVehiclesQueryDto,
  ): Promise<Paginated<AdminVehicleItemDto>> {
    return this.vehiclesService.list(query);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Sửa thông tin xe',
    description:
      'Biển số được chuẩn hóa, trùng biển số xe khác -> 409. Ghi nhật ký.',
  })
  @ApiOkResponse({ type: AdminVehicleItemDto })
  @ApiConflictResponse({ description: 'Biển số đã thuộc xe khác.' })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateVehicleDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AdminVehicleItemDto> {
    return this.vehiclesService.update(id, dto, actor);
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Xóa phương tiện',
    description:
      'Xóa mềm, giữ lịch sử gửi xe. Xe đang trong bãi -> 400. Ghi nhật ký.',
  })
  @ApiOkResponse({ description: '{ status: "deleted" }' })
  remove(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() actor: RequestUser,
  ): Promise<{ status: string }> {
    return this.vehiclesService.remove(id, actor);
  }
}
