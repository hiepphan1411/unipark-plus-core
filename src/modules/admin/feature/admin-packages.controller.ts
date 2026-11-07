import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AdminPackagesService } from './admin-packages.service';
import {
  AdminPackageDto,
  CreatePackageDto,
  SetPackageVisibilityDto,
  UpdatePackageDto,
} from '../dto/admin-packages.dto';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { UserRole } from '../../auth/util/auth.constants';

@ApiTags('Admin - Service packages')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN)
@Controller('admin/packages')
export class AdminPackagesController {
  constructor(private readonly packagesService: AdminPackagesService) {}

  @Get()
  @ApiOperation({
    summary: 'Tất cả gói dịch vụ',
    description: 'Gồm cả gói đang ẩn, kèm lượt mua, lượt gửi xe và quyền xóa.',
  })
  @ApiOkResponse({ type: [AdminPackageDto] })
  list(): Promise<AdminPackageDto[]> {
    return this.packagesService.list();
  }

  @Post()
  @ApiOperation({
    summary: 'Thêm gói',
    description:
      'Đặt giá, số ngày hiệu lực, đối tượng (SV/GV/tất cả). Ghi nhật ký.',
  })
  @ApiCreatedResponse({ type: AdminPackageDto })
  create(
    @Body() dto: CreatePackageDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AdminPackageDto> {
    return this.packagesService.create(dto, actor);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Sửa gói',
    description: 'Giá mới chỉ áp dụng cho lượt mua sau. Ghi nhật ký.',
  })
  @ApiOkResponse({ type: AdminPackageDto })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePackageDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AdminPackageDto> {
    return this.packagesService.update(id, dto, actor);
  }

  @Patch(':id/visibility')
  @ApiOperation({
    summary: 'Ẩn/hiện gói',
    description:
      'Ngừng bán và ngừng tự gia hạn; giữ nguyên thời hạn sử dụng đã mua, không tự hủy hoặc hoàn tiền.',
  })
  @ApiOkResponse({ type: AdminPackageDto })
  setVisibility(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SetPackageVisibilityDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AdminPackageDto> {
    return this.packagesService.setVisibility(id, dto.isActive, actor);
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Xóa gói',
    description:
      'Chỉ xóa gói chưa từng được mua và chưa có lượt gửi xe tham chiếu. Lịch sử hết hạn, hủy hoặc hoàn tiền vẫn chặn xóa; trả 409 và yêu cầu dùng Ẩn.',
  })
  @ApiOkResponse({ description: '{ status: "deleted" }' })
  @ApiConflictResponse({
    description: 'Gói đã có lịch sử mua hoặc lượt gửi xe.',
  })
  remove(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() actor: RequestUser,
  ): Promise<{ status: string }> {
    return this.packagesService.remove(id, actor);
  }
}
