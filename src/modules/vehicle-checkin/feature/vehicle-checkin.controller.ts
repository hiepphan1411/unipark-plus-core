import {
  Body,
  Controller,
  Get,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { VehicleCheckinService } from './vehicle-checkin.service';
import {
  CreateParkingSessionDto,
  ParkingSessionResponseDto,
} from '../dto/create-parking-session.dto';
import { Public } from '../../../common/decorators/public.decorator';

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
