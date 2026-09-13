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
import {
  CardCheckinDto,
  CardCheckinResponseDto,
} from '../dto/card-checkin.dto';
import { GateConfigResponseDto } from '../dto/gate-config-response.dto';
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

  @Public()
  @Post('checkin')
  @UseInterceptors(FileInterceptor('image'))
  @ApiOperation({
    summary: 'Check-in bằng thẻ RFID + ảnh xe (đối chiếu biển số đã đăng ký)',
    description:
      'Gọi bởi thiết bị cổng vào khi quẹt thẻ RFID (ảnh hiện upload thủ công cho đến khi nối ' +
      'được CAM). Tra cứu chủ thẻ và các xe đã đăng ký, gọi AI service nhận diện biển số, đối ' +
      'chiếu với các xe đã đăng ký; nếu khớp thì tạo ParkingSession và publish MQTT lệnh mở barrier.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        cardUid: {
          type: 'string',
          example: 'A1B2C3D4',
          description: 'UID thẻ RFID quẹt tại cổng vào.',
        },
        image: {
          type: 'string',
          format: 'binary',
          description:
            'Ảnh chụp xe từ camera cổng vào (upload thủ công tạm thời).',
        },
      },
      required: ['cardUid', 'image'],
    },
  })
  @ApiResponse({
    status: 201,
    description: 'Biển số khớp - đã tạo phiên check-in và gửi lệnh mở barrier.',
    type: CardCheckinResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Thiếu ảnh xe (field "image").' })
  @ApiResponse({
    status: 403,
    description: 'Biển số không khớp phương tiện đã đăng ký.',
  })
  @ApiResponse({
    status: 404,
    description: 'Thẻ RFID không tồn tại hoặc đã bị vô hiệu hoá.',
  })
  @ApiResponse({
    status: 422,
    description:
      'Chủ thẻ chưa đăng ký phương tiện nào, hoặc không nhận diện được biển số với độ tin cậy đủ cao.',
  })
  checkinByCard(
    @Body() dto: CardCheckinDto,
    @UploadedFile() image: Express.Multer.File,
  ) {
    return this.vehicleCheckinService.checkinByCard(dto, image);
  }

  @Public()
  @Get('gate-config')
  @ApiOperation({
    summary: 'Cấu hình ngưỡng/timeout cho ESP32 cổng vào',
    description:
      'ESP32 điều khiển chính gọi endpoint này lúc boot để lấy ngưỡng cảm biến HC-SR04 và các ' +
      'timeout liên quan đến barrier thay vì hardcode trong firmware.',
  })
  @ApiOkResponse({ type: GateConfigResponseDto })
  getGateConfig(): GateConfigResponseDto {
    return this.vehicleCheckinService.getGateConfig();
  }
}
