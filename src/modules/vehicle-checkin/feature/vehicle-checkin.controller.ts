import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { VehicleCheckinService } from './vehicle-checkin.service';
import {
  CreateParkingSessionDto,
  ParkingSessionResponseDto,
} from '../dto/create-parking-session.dto';
import {
  RegisterMyVehicleDto,
  VehicleResponseDto,
} from '../dto/my-vehicle.dto';
import { Public } from '../../../common/decorators/public.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

@ApiTags('Vehicle & Checkin')
@Controller('vehicle-checkin')
export class VehicleCheckinController {
  constructor(private readonly vehicleCheckinService: VehicleCheckinService) {}

  @Public()
  @Get('ping')
  @ApiOperation({
    summary: 'Ping VehicleCheckinModule',
    description:
      '{ status: "ok", module: "vehicle-checkin" } - xác nhận routing hoạt động.',
  })
  @ApiOkResponse({ description: 'Module đang hoạt động.' })
  ping(): { status: string; module: string } {
    return this.vehicleCheckinService.ping();
  }

  @ApiBearerAuth('access-token')
  @Get('vehicles')
  @ApiOperation({
    summary: 'Danh sách xe của tôi',
    description:
      'Trả về các phương tiện đã khai báo của người đang đăng nhập, xe mặc định xếp đầu.',
  })
  @ApiOkResponse({ description: 'Danh sách xe.', type: [VehicleResponseDto] })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập.' })
  listMyVehicles(@CurrentUser() user: RequestUser) {
    return this.vehicleCheckinService.listMyVehicles(user.userId);
  }

  @ApiBearerAuth('access-token')
  @Post('vehicles')
  @ApiOperation({
    summary: 'Khai báo phương tiện của tôi',
    description:
      'Gắn biển số vào tài khoản đang đăng nhập. Xe đầu tiên tự động là xe mặc định. Nếu ' +
      'biển số đã có sẵn trong hệ thống nhưng chưa có chủ (do cổng tự tạo khi camera bắt ' +
      'được biển lạ) thì bản ghi đó được gắn chủ, giữ nguyên lịch sử ra vào.',
  })
  @ApiResponse({
    status: 201,
    description: 'Khai báo thành công.',
    type: VehicleResponseDto,
  })
  @ApiResponse({
    status: 409,
    description: 'Biển số đã thuộc về tài khoản khác.',
  })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập.' })
  registerMyVehicle(
    @CurrentUser() user: RequestUser,
    @Body() dto: RegisterMyVehicleDto,
  ) {
    return this.vehicleCheckinService.registerMyVehicle(user.userId, dto);
  }

  @ApiBearerAuth('access-token')
  @Patch('vehicles/:vehicleId/default')
  @ApiOperation({
    summary: 'Đặt xe mặc định',
    description: 'Chỉ 1 xe được là mặc định - các xe còn lại tự động bị bỏ cờ.',
  })
  @ApiParam({ name: 'vehicleId', example: 12 })
  @ApiOkResponse({ description: 'Đã đặt xe mặc định.', type: VehicleResponseDto })
  @ApiNotFoundResponse({ description: 'Xe không thuộc về tài khoản này.' })
  setDefaultVehicle(
    @CurrentUser() user: RequestUser,
    @Param('vehicleId', ParseIntPipe) vehicleId: number,
  ) {
    return this.vehicleCheckinService.setDefaultVehicle(user.userId, vehicleId);
  }

  @ApiBearerAuth('access-token')
  @Delete('vehicles/:vehicleId')
  @ApiOperation({
    summary: 'Gỡ xe khỏi tài khoản',
    description:
      'Xoá mềm (is_delete=true) để các phiên gửi xe đã ghi nhận vẫn tham chiếu được tới xe. ' +
      'Nếu xe bị gỡ là xe mặc định thì xe khai báo gần nhất được nâng lên làm mặc định.',
  })
  @ApiParam({ name: 'vehicleId', example: 12 })
  @ApiOkResponse({ description: 'Đã gỡ xe.' })
  @ApiNotFoundResponse({ description: 'Xe không thuộc về tài khoản này.' })
  async removeMyVehicle(
    @CurrentUser() user: RequestUser,
    @Param('vehicleId', ParseIntPipe) vehicleId: number,
  ) {
    await this.vehicleCheckinService.removeMyVehicle(user.userId, vehicleId);
    return { status: 'ok' };
  }

  @Public()
  @Post('sessions')
  @UseInterceptors(FileInterceptor('image'))
  @ApiOperation({
    summary: 'Tạo phiên check-in xe (nhận diện biển số bằng AI)',
    description:
      'Gọi bởi thiết bị camera cổng vào (không qua JWT người dùng). Nhận ảnh xe, gọi AI ' +
      'service nhận diện biển số; nếu độ tin cậy >= 0.8 thì tạo (hoặc tái sử dụng) Vehicle và ' +
      'tạo ParkingSession với trạng thái CHECKED_IN.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        image: {
          type: 'string',
          format: 'binary',
          description: 'Ảnh chụp xe từ camera cổng vào.',
        },
        userId: {
          type: 'integer',
          example: 1,
          description: 'ID chủ xe (tùy chọn).',
        },
      },
      required: ['image'],
    },
  })
  @ApiResponse({
    status: 201,
    description: 'Tạo phiên check-in thành công.',
    type: ParkingSessionResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Thiếu ảnh xe (field "image").' })
  @ApiResponse({
    status: 422,
    description: 'Không nhận diện được biển số với độ tin cậy đủ cao (>= 0.8).',
  })
  createSession(
    @Body() dto: CreateParkingSessionDto,
    @UploadedFile() image: Express.Multer.File,
  ) {
    return this.vehicleCheckinService.createParkingSession(dto, image);
  }
}
