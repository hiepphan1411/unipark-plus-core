import { Body, Controller, Get, Put } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { SystemSettingsService } from './system-settings.service';
import {
  SystemSettingItemDto,
  UpdateSystemSettingsDto,
} from '../../dto/system-settings.dto';
import { Roles } from '../../../../common/decorators/roles.decorator';
import { CurrentUser } from '../../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../../common/decorators/current-user.decorator';
import { UserRole } from '../../../auth/util/auth.constants';

@ApiTags('System - Settings')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN)
@Controller('system/settings')
export class SystemSettingsController {
  constructor(private readonly settingsService: SystemSettingsService) {}

  @Get()
  @ApiOperation({
    summary: 'Danh sách cấu hình hệ thống',
    description:
      'Giá gửi xe, phí vãng lai, sức chứa bãi, điểm uy tín ban đầu, ngưỡng cảnh báo. Key chưa lưu trả giá trị mặc định.',
  })
  @ApiOkResponse({ type: [SystemSettingItemDto] })
  list(): Promise<SystemSettingItemDto[]> {
    return this.settingsService.list();
  }

  @Put()
  @ApiOperation({
    summary: 'Cập nhật cấu hình hệ thống',
    description:
      'Chỉ gửi các key cần đổi. Kiểm tra khoảng giá trị từng key, ghi nhật ký hệ thống.',
  })
  @ApiOkResponse({ type: [SystemSettingItemDto] })
  @ApiBadRequestResponse({
    description: 'Key không tồn tại hoặc giá trị ngoài khoảng.',
  })
  update(
    @CurrentUser() user: RequestUser,
    @Body() dto: UpdateSystemSettingsDto,
  ): Promise<SystemSettingItemDto[]> {
    return this.settingsService.update(dto.values, user.userId);
  }
}
