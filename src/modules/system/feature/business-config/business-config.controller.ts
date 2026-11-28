import { Body, Controller, Get, Put } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../../../../common/decorators/roles.decorator';
import { CurrentUser } from '../../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../../common/decorators/current-user.decorator';
import { UserRole } from '../../../auth/util/auth.constants';
import {
  BusinessConfigItemDto,
  UpdateBusinessConfigDto,
} from '../../dto/business-config.dto';
import { BusinessConfigService } from './business-config.service';

@ApiTags('System - Business config')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN)
@Controller('system/business-config')
export class BusinessConfigController {
  constructor(private readonly service: BusinessConfigService) {}

  @Get()
  @ApiOperation({
    summary: 'Toàn bộ cấu hình nghiệp vụ',
    description:
      'Gom giá gửi xe, sức chứa, điểm cộng/trừ uy tín, hạng và quyền lợi, ví và gói về một danh sách. ' +
      'Mục chưa lưu trả giá trị mặc định. Không có tác dụng phụ.',
  })
  @ApiOkResponse({ type: [BusinessConfigItemDto] })
  list(): Promise<BusinessConfigItemDto[]> {
    return this.service.list();
  }

  @Put()
  @ApiOperation({
    summary: 'Cập nhật cấu hình nghiệp vụ',
    description:
      'Chỉ gửi các key cần đổi. Kiểm tra khoảng giá trị và ràng buộc giữa các ngưỡng trước khi ghi, ' +
      'áp dụng ngay cho lượt gửi xe và giao dịch mới, ghi nhật ký hệ thống.',
  })
  @ApiOkResponse({ type: [BusinessConfigItemDto] })
  @ApiBadRequestResponse({
    description:
      'Key không tồn tại, giá trị ngoài khoảng hoặc ngưỡng sai thứ tự.',
  })
  update(
    @CurrentUser() user: RequestUser,
    @Body() dto: UpdateBusinessConfigDto,
  ): Promise<BusinessConfigItemDto[]> {
    return this.service.update(dto.values, user.userId);
  }
}
