import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { VehicleCheckinService } from './vehicle-checkin.service';
import {
  CreateParkingSessionDto,
  ParkingSessionResponseDto,
} from '../dto/create-parking-session.dto';
import { TriggerCameraDto } from '../dto/trigger-camera.dto';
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
  @Post('trigger-camera')
  @ApiOperation({
    summary: 'Kích hoạt ESP32-CAM chụp ảnh từ xa (Dành cho Test Swagger)',
    description:
      'Gửi một tín hiệu HTTP GET từ Backend tới route /capture của ESP32-CAM (vd: http://192.168.1.50/capture). ' +
      'ESP32-CAM sẽ tự động bật đèn flash, chụp ảnh và gửi về Backend để xử lý ALPR.',
  })
  @ApiResponse({
    status: 200,
    description: 'Đã phát tín hiệu kích hoạt chụp ảnh tới ESP32-CAM thành công.',
  })
  @ApiResponse({
    status: 503,
    description:
      'Không thể kết nối tới ESP32-CAM (vui lòng kiểm tra lại IP/WiFi ESP32-CAM).',
  })
  triggerCamera(@Body() dto: TriggerCameraDto) {
    return this.vehicleCheckinService.triggerCameraCapture(dto);
  }

  @Public()
  @Get('trigger-camera-image')
  @ApiOperation({
    summary: 'Kích hoạt ESP32-CAM chụp & Trả về TRỰC TIẾP FILE ẢNH JPEG (Có xử lý ALPR)',
    description:
      'Backend kích hoạt ESP32-CAM chụp ảnh, chạy quy trình Check-in/ALPR, trích xuất ảnh entryImage và trả trực tiếp file binary image/jpeg về cho trình duyệt.',
  })
  @ApiProduces('image/jpeg')
  @ApiResponse({
    status: 200,
    description: 'Trả về file binary image/jpeg của ảnh chụp phiên check-in.',
  })
  async triggerCameraImage(
    @Query('cameraUrl') cameraUrl: string,
    @Res() res: Response,
  ) {
    const url = cameraUrl || 'http://192.168.210.228/capture';
    const buffer =
      await this.vehicleCheckinService.triggerCameraAndReturnJpg(url);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader(
      'Content-Disposition',
      'inline; filename="checkin-result.jpg"',
    );
    res.send(buffer);
  }

  @Public()
  @Post('test-camera-photo')
  @ApiOperation({
    summary: 'TEST THUẦN: Lấy ảnh trực tiếp từ ESP32-CAM (Không gọi AI, Không lưu CSDL)',
    description:
      'Gửi request lấy ảnh JPEG từ ESP32-CAM (vd: http://192.168.210.228/still hoặc /capture) và trả về chuỗi Base64 imageBase64 để xem trực tiếp ảnh chụp trên Swagger UI.',
  })
  @ApiResponse({
    status: 200,
    description: 'Trả về chuỗi Base64 của ảnh vừa chụp từ ESP32-CAM.',
  })
  testCameraPhoto(@Body() dto: TriggerCameraDto) {
    return this.vehicleCheckinService.testFetchCameraPhoto(dto);
  }

  @Public()
  @Get('test-camera-image')
  @ApiOperation({
    summary: 'TEST THUẦN: Tải / Xem trực tiếp file ảnh JPEG từ ESP32-CAM',
    description:
      'Gửi request lấy ảnh từ ESP32-CAM (vd: http://192.168.210.228/still) và trả về thẳng file binary JPEG (Content-Type: image/jpeg). Có thể dán đường link này vào tab trình duyệt để hiển thị/tải ảnh ngay lập tức.',
  })
  @ApiProduces('image/jpeg')
  @ApiResponse({
    status: 200,
    description: 'File ảnh binary image/jpeg chụp từ ESP32-CAM.',
  })
  async testCameraImage(
    @Query('cameraUrl') cameraUrl: string,
    @Res() res: Response,
  ) {
    const url = cameraUrl || 'http://192.168.210.228/still';
    const buffer = await this.vehicleCheckinService.fetchRawCameraImage(url);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader(
      'Content-Disposition',
      'inline; filename="esp32-capture.jpg"',
    );
    res.send(buffer);
  }

  @Public()
  @Post('test-photo')
  @UseInterceptors(FileInterceptor('image'))
  @ApiOperation({
    summary: 'TEST THUẦN: ESP32-CAM POST ảnh lên (Không gọi AI, Không lưu CSDL)',
    description:
      'Endpoint nhận ảnh từ ESP32-CAM để test duy nhất khả năng truyền tải dữ liệu ảnh qua HTTP. Trả về dung lượng file và ảnh dạng Base64.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        image: {
          type: 'string',
          format: 'binary',
          description: 'File ảnh chụp từ ESP32-CAM.',
        },
      },
      required: ['image'],
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Xác nhận nhận ảnh thành công và trả về dữ liệu Base64.',
  })
  testPhoto(@UploadedFile() image: Express.Multer.File) {
    return this.vehicleCheckinService.testReceivePhoto(image);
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
