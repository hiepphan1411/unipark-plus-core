import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UserRole } from '../../auth/util/auth.constants';
import {
  UpdateWalkInDetectionDto,
  WalkInConfigResponseDto,
  WalkInDetectionDto,
  type WalkInDirection,
  WalkInStartResponseDto,
} from '../dto/walk-in.dto';
import { WalkInFlowService } from './walk-in-flow.service';

enum WalkInDirectionParam {
  ENTRY = 'entry',
  EXIT = 'exit',
}

const DIRECTION_PIPE = new ParseEnumPipe(WalkInDirectionParam);

@ApiTags('Walk-in (khách vãng lai)')
@ApiBearerAuth('access-token')
@Roles(UserRole.SECURITY, UserRole.ADMIN)
@Controller('vehicle-checkin/walk-in')
export class WalkInController {
  constructor(private readonly walkInFlowService: WalkInFlowService) {}

  @Get('config')
  @ApiOperation({
    summary: 'Camera + trạng thái nhận diện siêu âm của luồng khách vãng lai',
    description:
      'Trả URL chụp/stream của camera khuôn mặt và 2 camera biển số (đọc từ camera_configs), ' +
      'trạng thái công tắc siêu âm và cổng nào đang có lượt chạy dở. Không có tác dụng phụ.',
  })
  @ApiOkResponse({ type: WalkInConfigResponseDto })
  getConfig(): Promise<WalkInConfigResponseDto> {
    return this.walkInFlowService.getConfig();
  }

  @Put('detection')
  @ApiOperation({
    summary: 'Bật/tắt nhận diện xe bằng cảm biến siêu âm (mặc định tắt)',
    description:
      'Publish MQTT retained unipark/gate/walkin-detection để devkit bật/tắt việc tự phát hiện ' +
      'xe khách vãng lai (HC-SR04 < ngưỡng cm trong dwellMs mà không ai quẹt thẻ). Khi tắt, BE ' +
      'cũng bỏ qua mọi tín hiệu vehicle-detected. Trạng thái về TẮT khi khởi động lại server.',
  })
  @ApiOkResponse({ type: WalkInDetectionDto })
  setDetection(@Body() dto: UpdateWalkInDetectionDto): WalkInDetectionDto {
    return this.walkInFlowService.setDetection(dto.enabled);
  }

  @Post(':direction/start')
  @ApiOperation({
    summary: 'Bắt đầu 1 lượt check-in/check-out khách vãng lai',
    description:
      'Chạy nền: entry = chụp khuôn mặt tới khi đạt -> đọc biển -> mở phiên (lưu ảnh mặt, biển, ' +
      'vector khuôn mặt) -> MQTT mở barrier vào. exit = đọc biển -> tìm phiên -> xác minh khuôn ' +
      'mặt -> tính phí -> QR SePay (webhook xác nhận thì tự mở barrier ra). Tiến trình qua ' +
      'WebSocket /ws/gate-monitor: walkin:flow-event, walkin:result.',
  })
  @ApiParam({ name: 'direction', enum: WalkInDirectionParam })
  @ApiOkResponse({ type: WalkInStartResponseDto })
  @ApiResponse({ status: 409, description: 'Cổng này đang chạy 1 lượt khác.' })
  start(
    @Param('direction', DIRECTION_PIPE) direction: WalkInDirection,
  ): WalkInStartResponseDto {
    return this.walkInFlowService.start(direction, 'WEB');
  }

  @Post(':direction/cancel')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Huỷ lượt khách vãng lai đang chạy',
    description:
      'Dừng ở lần chụp kế tiếp, báo DENY cho firmware. Phiên đã mở/đóng trước đó không bị hoàn tác.',
  })
  @ApiParam({ name: 'direction', enum: WalkInDirectionParam })
  @ApiResponse({ status: 204, description: 'Đã yêu cầu huỷ.' })
  @ApiResponse({
    status: 404,
    description: 'Cổng này không có lượt nào đang chạy.',
  })
  cancel(@Param('direction', DIRECTION_PIPE) direction: WalkInDirection): void {
    this.walkInFlowService.cancel(direction);
  }
}
