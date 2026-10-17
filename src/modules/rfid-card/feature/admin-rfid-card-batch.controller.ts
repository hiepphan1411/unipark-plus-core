import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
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
import { RfidCardIssuanceService } from './rfid-card-issuance.service';
import {
  AdminRfidCardBatchDto,
  CreateRfidCardBatchDto,
  UpdateRfidCardBatchDto,
} from '../dto/rfid-card-issuance.dto';
import {
  AdminPageQueryDto,
  type Paginated,
} from '../../admin/dto/admin-common.dto';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UserRole } from '../../auth/util/auth.constants';

// Mở/đóng đợt là việc của quản trị; bảo vệ chỉ xem để biết đợt nào đang phát thẻ
@ApiTags('Admin - RFID card batches')
@ApiBearerAuth('access-token')
@Controller('admin/rfid-card-batches')
export class AdminRfidCardBatchController {
  constructor(private readonly service: RfidCardIssuanceService) {}

  @Get()
  @Roles(UserRole.ADMIN, UserRole.SECURITY)
  @ApiOperation({
    summary: 'Danh sách đợt đăng ký thẻ',
    description:
      'Mới nhất trước, kèm trạng thái tính theo thời điểm hiện tại và số yêu cầu theo từng trạng thái.',
  })
  @ApiOkResponse({ type: [AdminRfidCardBatchDto] })
  list(
    @Query() query: AdminPageQueryDto,
  ): Promise<Paginated<AdminRfidCardBatchDto>> {
    return this.service.listBatches(query);
  }

  @Post()
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'Mở đợt đăng ký thẻ',
    description:
      'Sinh viên/giảng viên thấy đợt trên app (kể cả trước giờ mở) và đăng ký được trong khung thời gian. Ghi nhật ký hệ thống.',
  })
  @ApiCreatedResponse({ type: AdminRfidCardBatchDto })
  @ApiBadRequestResponse({
    description: 'Thời gian kết thúc không sau bắt đầu.',
  })
  create(
    @Body() dto: CreateRfidCardBatchDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AdminRfidCardBatchDto> {
    return this.service.createBatch(dto, actor);
  }

  @Patch(':id')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'Sửa đợt đăng ký thẻ',
    description:
      'capacity = null là bỏ giới hạn; không hạ số suất xuống dưới số yêu cầu đã nhận. Ghi nhật ký hệ thống.',
  })
  @ApiOkResponse({ type: AdminRfidCardBatchDto })
  @ApiBadRequestResponse({
    description: 'Khung thời gian sai hoặc số suất nhỏ hơn số đã đăng ký.',
  })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRfidCardBatchDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AdminRfidCardBatchDto> {
    return this.service.updateBatch(id, dto, actor);
  }

  @Post(':id/close')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'Đóng sớm đợt đăng ký',
    description:
      'Ngừng nhận đăng ký mới; yêu cầu đã nhận vẫn duyệt/cấp thẻ bình thường. Ghi nhật ký hệ thống.',
  })
  @ApiOkResponse({ type: AdminRfidCardBatchDto })
  @ApiConflictResponse({ description: 'Đợt đã đóng.' })
  close(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<AdminRfidCardBatchDto> {
    return this.service.closeBatch(id, actor);
  }

  @Delete(':id')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'Xoá đợt đăng ký',
    description:
      'Chỉ xoá được đợt chưa có ai đăng ký (tạo nhầm); đợt đã có yêu cầu thì đóng thay vì xoá.',
  })
  @ApiOkResponse({ description: '{ status: "deleted" }' })
  @ApiConflictResponse({ description: 'Đợt đã có người đăng ký.' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<{ status: string }> {
    return this.service.deleteBatch(id, actor);
  }
}
