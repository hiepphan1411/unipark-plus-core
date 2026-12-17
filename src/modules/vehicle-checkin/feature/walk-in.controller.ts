import {
  Body,
  Controller,
  Get,
  Headers,
  Ip,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UserRole } from '../../auth/util/auth.constants';
import {
  FaceImageAccessDto,
  FaceImageAccessLogDto,
  FaceImageAccessResponseDto,
  GuestCashPaymentResponseDto,
  GuestPaymentHintDto,
  WalkInConfigResponseDto,
  type WalkInDirection,
  WalkInStartResponseDto,
} from '../dto/walk-in.dto';
import { FaceAccessLogService } from './face-access-log.service';
import { VehicleCheckinService } from './vehicle-checkin.service';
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
  constructor(
    private readonly walkInFlowService: WalkInFlowService,
    private readonly vehicleCheckinService: VehicleCheckinService,
    private readonly faceAccessLogService: FaceAccessLogService,
  ) {}

  @Post('face-access')
  @ApiOperation({
    summary: 'Ghi nhật ký trước khi xem rõ ảnh khuôn mặt hoặc ảnh lượt gửi xe',
    description:
      'Màn cổng chỉ hiện ảnh khuôn mặt vãng lai đã làm mờ; màn Lượt gửi xe làm mờ ảnh lúc vào/ra ' +
      '(source=history). Muốn xem rõ phải chọn lý do; endpoint ghi người xem, nguồn ảnh, phiên, ' +
      'lý do và IP vào system_logs. Ghi thất bại thì trả lỗi và web giữ ảnh mờ.',
  })
  @ApiOkResponse({ type: FaceImageAccessResponseDto })
  recordFaceAccess(
    @Body() dto: FaceImageAccessDto,
    @CurrentUser('userId') userId: number,
    @Ip() ip: string,
    @Headers('x-forwarded-for') forwardedFor?: string,
  ): Promise<FaceImageAccessResponseDto> {
    const clientIp = forwardedFor?.split(',')[0]?.trim() || ip || null;
    return this.faceAccessLogService.record(dto, userId, clientIp);
  }

  @Get('face-access')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'Nhật ký xem ảnh khuôn mặt',
    description:
      '200 lượt xem rõ ảnh khuôn mặt gần nhất: ai xem, lúc nào, phiên nào, lý do. Chỉ admin. ' +
      'Không có tác dụng phụ.',
  })
  @ApiOkResponse({ type: [FaceImageAccessLogDto] })
  listFaceAccess(): Promise<FaceImageAccessLogDto[]> {
    return this.faceAccessLogService.list();
  }

  @Get('config')
  @ApiOperation({
    summary: 'Camera của luồng khách vãng lai',
    description:
      'Trả URL chụp/stream của camera khuôn mặt và 2 camera biển số (đọc từ camera_configs) ' +
      'và cổng nào đang có lượt chạy dở. Không có tác dụng phụ.',
  })
  @ApiOkResponse({ type: WalkInConfigResponseDto })
  getConfig(): Promise<WalkInConfigResponseDto> {
    return this.walkInFlowService.getConfig();
  }

  @Post('sessions/:id/cash')
  @ApiOperation({
    summary: 'Xác nhận đã thu tiền mặt của khách vãng lai',
    description:
      'Dùng khi khách trả tiền mặt thay vì quét QR. Ghi giao dịch tiền mặt, đóng phiên đang chờ ' +
      'thanh toán, gửi lệnh mở barrier cổng ra và phát checkout:payment-confirmed như khi SePay báo đủ tiền.',
  })
  @ApiParam({ name: 'id', description: 'Mã phiên gửi xe' })
  @ApiOkResponse({ type: GuestCashPaymentResponseDto })
  @ApiResponse({ status: 409, description: 'Phiên không còn chờ thanh toán.' })
  confirmCash(
    @Param('id') id: string,
    @CurrentUser('userId') actorId: number,
  ): Promise<GuestCashPaymentResponseDto> {
    return this.vehicleCheckinService.confirmCashPayment(id, actorId);
  }

  @Get('payment-hint')
  @ApiOperation({
    summary: 'Cách trả lần trước của một biển số',
    description:
      'Trả phương thức (cash/bank_transfer) của lần gửi khách vãng lai gần nhất cùng biển số để ' +
      'màn cổng ra mở sẵn đúng cách trả. Không có tác dụng phụ.',
  })
  @ApiQuery({ name: 'plate', example: '59X1-123.45' })
  @ApiOkResponse({ type: GuestPaymentHintDto })
  paymentHint(@Query('plate') plate = ''): Promise<GuestPaymentHintDto> {
    return this.vehicleCheckinService.findLastGuestPaymentMethod(plate);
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
