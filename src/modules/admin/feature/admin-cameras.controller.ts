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
  StreamableFile,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { AdminCamerasService } from './admin-cameras.service';
import {
  AdminCameraDto,
  CameraScanResultDto,
  CreateCameraDto,
  UpdateCameraDto,
} from '../dto/admin-cameras.dto';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { UserRole } from '../../auth/util/auth.constants';

@ApiTags('Admin - Cameras')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN)
@Controller('admin/cameras')
export class AdminCamerasController {
  constructor(private readonly camerasService: AdminCamerasService) {}

  @Get()
  @ApiOperation({
    summary: 'Danh sách camera',
    description: 'Kèm ROI đã vẽ và số vi phạm mỗi camera đã ghi nhận.',
  })
  @ApiOkResponse({ type: [AdminCameraDto] })
  list(): Promise<AdminCameraDto[]> {
    return this.camerasService.list();
  }

  @Post()
  @ApiOperation({
    summary: 'Thêm camera',
    description:
      'Gán vai trò cổng vào/ra/giám sát, URL chụp ảnh, ngưỡng góc lệch, ROI.',
  })
  @ApiCreatedResponse({ type: AdminCameraDto })
  @ApiConflictResponse({ description: 'Trùng mã camera.' })
  create(
    @Body() dto: CreateCameraDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AdminCameraDto> {
    return this.camerasService.create(dto, actor);
  }

  @Post('scan')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Quét lại IP camera theo tên thiết bị',
    description:
      'Hỏi camera gateway trên laptop các ESP32 đang bắt Mobile Hotspot, khớp theo deviceName rồi ' +
      'cập nhật URL chụp và URL stream. Camera không tìm thấy giữ nguyên URL cũ. Ghi nhật ký.',
  })
  @ApiOkResponse({ type: CameraScanResultDto })
  @ApiServiceUnavailableResponse({
    description: 'Gateway không phản hồi hoặc Mobile Hotspot đang tắt.',
  })
  scan(@CurrentUser() actor: RequestUser): Promise<CameraScanResultDto> {
    return this.camerasService.scan(actor);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Cập nhật camera',
    description: 'Gửi roi = [] để xóa vùng ROI. Ghi nhật ký.',
  })
  @ApiOkResponse({ type: AdminCameraDto })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCameraDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AdminCameraDto> {
    return this.camerasService.update(id, dto, actor);
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Xóa camera',
    description: 'Camera đã ghi vi phạm trong sổ uy tín không xóa được (409).',
  })
  @ApiOkResponse({ description: '{ status: "deleted" }' })
  @ApiConflictResponse({ description: 'Camera đã có vi phạm trong sổ.' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<{ status: string }> {
    return this.camerasService.remove(id, actor);
  }

  @Get(':id/snapshot')
  @ApiOperation({
    summary: 'Ảnh hiện tại của camera',
    description:
      'Backend chụp hộ từ URL camera - web gọi lặp lại để làm live feed khi vẽ ROI.',
  })
  @ApiProduces('image/jpeg')
  @ApiServiceUnavailableResponse({ description: 'Camera không phản hồi.' })
  async snapshot(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<StreamableFile> {
    const image = await this.camerasService.snapshot(id);
    return new StreamableFile(image, {
      type: 'image/jpeg',
      disposition: 'inline',
    });
  }
}
