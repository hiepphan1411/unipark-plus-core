import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AdminUsersService } from './admin-users.service';
import {
  AccountSearchItemDto,
  AdminUserDetailDto,
  AdminUserItemDto,
  CreateUserDto,
  ListUsersQueryDto,
  UpdateUserDto,
} from '../dto/admin-users.dto';
import type { Paginated } from '../dto/admin-common.dto';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { UserRole } from '../../auth/util/auth.constants';

@ApiTags('Admin - Users')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN)
@Controller('admin/users')
export class AdminUsersController {
  constructor(private readonly usersService: AdminUsersService) {}

  @Get()
  @ApiOperation({
    summary: 'Danh sách tài khoản',
    description:
      'Tìm theo email/họ tên/SĐT/MSSV, lọc vai trò/trạng thái, sắp xếp theo ngày tạo, tên hoặc điểm uy tín.',
  })
  @ApiOkResponse({ type: [AdminUserItemDto] })
  list(
    @Query() query: ListUsersQueryDto,
  ): Promise<Paginated<AdminUserItemDto>> {
    return this.usersService.list(query);
  }

  // Bảo vệ cũng cần tìm tài khoản để gán thẻ RFID
  @Roles(UserRole.ADMIN, UserRole.SECURITY)
  @Get('search')
  @ApiOperation({
    summary: 'Tìm nhanh tài khoản đang hoạt động',
    description:
      'Tối đa 10 kết quả, dùng cho ô chọn tài khoản (gán thẻ RFID, xếp ca). Bảo vệ được gọi.',
  })
  @ApiOkResponse({ type: [AccountSearchItemDto] })
  search(@Query('q') q: string): Promise<AccountSearchItemDto[]> {
    return this.usersService.search(q);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Chi tiết tài khoản',
    description:
      'Kèm số dư ví, phương tiện, thẻ RFID, thống kê và 5 sự kiện uy tín gần nhất.',
  })
  @ApiOkResponse({ type: AdminUserDetailDto })
  detail(@Param('id', ParseIntPipe) id: number): Promise<AdminUserDetailDto> {
    return this.usersService.detail(id);
  }

  @Post()
  @ApiOperation({
    summary: 'Thêm tài khoản thủ công',
    description:
      'Tài khoản tạo bởi Admin được coi là đã xác thực email, điểm uy tín lấy theo Cài đặt. Ghi nhật ký.',
  })
  @ApiCreatedResponse({ type: AdminUserDetailDto })
  @ApiConflictResponse({ description: 'Email/tên đăng nhập đã tồn tại.' })
  create(
    @Body() dto: CreateUserDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AdminUserDetailDto> {
    return this.usersService.create(dto, actor);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Sửa thông tin tài khoản',
    description:
      'Đổi vai trò sẽ thu hồi mọi phiên đăng nhập của người đó. Ghi nhật ký.',
  })
  @ApiOkResponse({ type: AdminUserDetailDto })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateUserDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AdminUserDetailDto> {
    return this.usersService.update(id, dto, actor);
  }

  @Patch(':id/lock')
  @ApiOperation({
    summary: 'Khóa tài khoản',
    description:
      'Thu hồi mọi phiên ngay, đăng nhập bị từ chối (ACCOUNT_LOCKED). Không tự khóa chính mình.',
  })
  @ApiOkResponse({ type: AdminUserDetailDto })
  @ApiBadRequestResponse({ description: 'Tự khóa chính mình.' })
  lock(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() actor: RequestUser,
  ): Promise<AdminUserDetailDto> {
    return this.usersService.setLocked(id, true, actor);
  }

  @Patch(':id/unlock')
  @ApiOperation({ summary: 'Mở khóa tài khoản' })
  @ApiOkResponse({ type: AdminUserDetailDto })
  unlock(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() actor: RequestUser,
  ): Promise<AdminUserDetailDto> {
    return this.usersService.setLocked(id, false, actor);
  }
}
